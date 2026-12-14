import { describe, expect, it } from 'vitest';
import type { LookupBatchRequest, StreamEvent } from '@needed/lookup';
import { draftFromRequest } from '../lib/draft';
import { isSpaceId, newSpaceId, parseSession } from '../lib/session';
import { EXAMPLE_REQUEST } from '../data';
import {
  LookupClientError,
  clearTrail,
  getShotBlobUrl,
  getSpace,
  getTrail,
  newSseState,
  parseSse,
  startLookup,
  stopAgent,
} from './client';
import { clearInvite, loadInvite, saveInvite, type InviteStorage } from './invite';

const BASE = 'http://api.example.test';
const SPACE = '6f1f5c1e-8a51-4c43-9d3c-2b6f7d0c4a11';
const BATCH: LookupBatchRequest = {
  spaceId: SPACE,
  items: [
    {
      placeId: 'gj-daereungwon',
      place: { name: '대릉원', category: 'sight', city: '경주', address: null, lat: null, lng: null },
      date: '2026-12-05',
      from: null,
    },
  ],
};

const sse = (type: string, data: object) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
const AGENT = sse('agent', { agentId: 'a1', placeName: '대릉원', state: 'running' });
const DONE = sse('batch-done', { done: 1, failed: 0, stopped: 0 });

/** 본문을 주어진 조각대로 흘려보내는 응답 */
function streamResponse(chunks: string[], opts: { hold?: boolean } = {}): Response {
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) controller.enqueue(enc.encode(c));
      if (!opts.hold) controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

interface Call {
  url: string;
  init: RequestInit | undefined;
}
function fakeFetch(respond: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    return respond(url, init);
  }) as typeof fetch;
  return { fn, calls };
}

describe('① 조각난 SSE 본문을 바르게 나눈다', () => {
  it('줄 중간, 글자 중간에서 잘린 조각을 이어 붙인다', () => {
    const text = AGENT + ': keep-alive\n\n' + sse('progress', { event: { agentId: 'a1', kind: 'site', label: '경주시 관광 안내 확인 중', host: 'x' } }) + DONE;
    // 한 글자씩 잘라도, 세 글자씩 잘라도 같은 이벤트가 나온다
    for (const size of [1, 3, 17, text.length]) {
      const state = newSseState();
      const out: StreamEvent[] = [];
      for (let i = 0; i < text.length; i += size) out.push(...parseSse(text.slice(i, i + size), state));
      expect(out.map((e) => e.type)).toEqual(['agent', 'progress', 'batch-done']);
      expect(out[1]).toMatchObject({ event: { label: '경주시 관광 안내 확인 중' } });
    }
  });

  it('\\r\\n 줄바꿈, 여러 data 줄, 모르는 줄을 다룬다', () => {
    const state = newSseState();
    const raw = 'event: agent\r\ndata: {"type":"agent",\r\ndata: "agentId":"a1","placeName":"첨성대","state":"queued"}\r\nid: 7\r\n\r\n';
    expect(parseSse(raw, state)).toEqual([{ type: 'agent', agentId: 'a1', placeName: '첨성대', state: 'queued' }]);
  });

  it('JSON이 아닌 data와 type이 없는 data는 버린다', () => {
    const state = newSseState();
    expect(parseSse('event: x\ndata: 잘못\n\ndata: {"a":1}\n\n', state)).toEqual([]);
  });

  it('fetch 본문을 읽어 이벤트를 차례로 넘기고, batch-done이면 done으로 끝난다', async () => {
    const text = AGENT + DONE;
    const { fn, calls } = fakeFetch(() => streamResponse([text.slice(0, 10), text.slice(10, 50), text.slice(50)]));
    const seen: string[] = [];
    const end = await startLookup(BATCH, { invite: 'open-sesame', base: BASE, fetch: fn, onEvent: (e) => seen.push(e.type) });
    expect(end).toBe('done');
    expect(seen).toEqual(['agent', 'batch-done']);
    const call = calls[0]!;
    expect(call.url).toBe(`${BASE}/api/lookups`);
    expect(call.init?.method).toBe('POST');
    const headers = new Headers(call.init?.headers);
    expect(headers.get('x-needed-invite')).toBe('open-sesame');
    expect(headers.get('accept')).toBe('text/event-stream');
    expect(JSON.parse(String(call.init?.body))).toEqual(BATCH);
    // 암호는 주소에 들어가지 않는다
    expect(call.url).not.toContain('open-sesame');
  });

  it('batch-done 없이 본문이 끝나면 closed(연결이 끊김)', async () => {
    const { fn } = fakeFetch(() => streamResponse([AGENT]));
    expect(await startLookup(BATCH, { invite: 'x', base: BASE, fetch: fn, onEvent: () => {} })).toBe('closed');
  });
});

describe('② 401 → bad_invite', () => {
  it('암호가 틀리면 bad_invite 오류를 낸다', async () => {
    const { fn } = fakeFetch(() => jsonResponse(401, { error: { code: 'bad_invite', message: '초대 암호가 맞지 않습니다' } }));
    const err = await startLookup(BATCH, { invite: 'x', base: BASE, fetch: fn, onEvent: () => {} }).catch((e) => e);
    expect(err).toBeInstanceOf(LookupClientError);
    expect(err.code).toBe('bad_invite');
    expect(err.status).toBe(401);
  });

  it('본문이 JSON이 아니어도 401은 bad_invite다', async () => {
    const { fn } = fakeFetch(() => new Response('nope', { status: 401 }));
    await expect(getSpace(SPACE, { invite: 'x', base: BASE, fetch: fn })).rejects.toMatchObject({ code: 'bad_invite' });
  });

  it('머리글에 넣을 수 없는 글자(한글 등)는 보내지 않고 bad_invite', async () => {
    const { fn, calls } = fakeFetch(() => streamResponse([DONE]));
    await expect(startLookup(BATCH, { invite: '암호', base: BASE, fetch: fn, onEvent: () => {} })).rejects.toMatchObject({
      code: 'bad_invite',
    });
    expect(calls).toHaveLength(0);
  });

  it('여러 번 틀려 막히면(429) 서버의 말을 그대로 넘긴다', async () => {
    const { fn } = fakeFetch(() => jsonResponse(429, { error: { code: 'bad_invite', message: '10분 뒤에 다시 해 주세요' } }));
    await expect(startLookup(BATCH, { invite: 'x', base: BASE, fetch: fn, onEvent: () => {} })).rejects.toMatchObject({
      code: 'bad_invite',
      status: 429,
      message: '10분 뒤에 다시 해 주세요',
    });
  });

  it('Claude가 없으면 no_ai, 서버에 닿지 않으면 unreachable', async () => {
    const noAi = fakeFetch(() => jsonResponse(503, { error: { code: 'no_ai', message: '지금은 알아보기를 쓸 수 없습니다' } }));
    await expect(startLookup(BATCH, { invite: 'x', base: BASE, fetch: noAi.fn, onEvent: () => {} })).rejects.toMatchObject({ code: 'no_ai' });
    const down = fakeFetch(() => {
      throw new TypeError('Failed to fetch');
    });
    await expect(startLookup(BATCH, { invite: 'x', base: BASE, fetch: down.fn, onEvent: () => {} })).rejects.toMatchObject({
      code: 'unreachable',
    });
    // 프록시가 서버에 닿지 못하면 502·504를 낸다. 이것도 서버에 닿지 않은 것이다
    const proxy = fakeFetch(() => new Response('', { status: 502 }));
    await expect(getSpace(SPACE, { invite: 'x', base: BASE, fetch: proxy.fn })).rejects.toMatchObject({ code: 'unreachable' });
  });
});

describe('③ signal로 끊으면 멈춘다', () => {
  it('읽는 중에 끊으면 aborted로 끝나고 더 넘기지 않는다', async () => {
    const controller = new AbortController();
    const { fn, calls } = fakeFetch((_url, init) => {
      const res = streamResponse([AGENT], { hold: true });
      // 진짜 fetch처럼 signal이 끊기면 본문 읽기도 끊긴다
      init?.signal?.addEventListener('abort', () => void res.body?.cancel().catch(() => {}));
      return res;
    });
    const seen: string[] = [];
    const run = startLookup(BATCH, {
      invite: 'x',
      base: BASE,
      fetch: fn,
      signal: controller.signal,
      onEvent: (e) => {
        seen.push(e.type);
        controller.abort();
      },
    });
    expect(await run).toBe('aborted');
    expect(seen).toEqual(['agent']);
    expect(calls[0]!.init?.signal).toBeDefined();
  });

  it('보내기 전에 이미 끊겼으면 aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const { fn } = fakeFetch((_url, init) => {
      if (init?.signal?.aborted) throw new DOMException('aborted', 'AbortError');
      return streamResponse([DONE]);
    });
    expect(await startLookup(BATCH, { invite: 'x', base: BASE, fetch: fn, signal: controller.signal, onEvent: () => {} })).toBe('aborted');
  });
});

describe('묶음 조회, 걸음, 사진, 정리하기, 멈추기', () => {
  it('주소와 방법이 서버와 맞다', async () => {
    const { fn, calls } = fakeFetch((url, init) => {
      if (url.endsWith(`/spaces/${SPACE}`)) return jsonResponse(200, { spaceId: SPACE, agents: [], latest: {}, lastUsedAt: 'x' });
      if (url.endsWith('/trail') && init?.method === 'DELETE') return jsonResponse(200, { ok: true });
      if (url.endsWith('/trail')) return jsonResponse(200, { steps: [{ agentId: 'a1', seq: 1 }] });
      if (url.endsWith('/stop')) return jsonResponse(200, { stopped: true });
      return new Response(new Uint8Array([0xff, 0xd8]), { status: 200, headers: { 'content-type': 'image/jpeg' } });
    });
    const opts = { invite: 'x', base: `${BASE}/`, fetch: fn };
    expect((await getSpace(SPACE, opts))?.spaceId).toBe(SPACE);
    expect(await getTrail(SPACE, 'a1', opts)).toEqual([{ agentId: 'a1', seq: 1 }]);
    expect(await stopAgent(SPACE, 'a1', opts)).toBe(true);
    await clearTrail(SPACE, opts);
    const made: Blob[] = [];
    const url = await getShotBlobUrl(SPACE, 's1', { ...opts, createObjectURL: (b) => (made.push(b), 'blob:x') });
    expect(url).toBe('blob:x');
    expect(made[0]!.type).toBe('image/jpeg');
    expect(calls.map((c) => `${c.init?.method ?? 'GET'} ${c.url.replace(BASE, '')}`)).toEqual([
      `GET /api/spaces/${SPACE}`,
      `GET /api/spaces/${SPACE}/agents/a1/trail`,
      `POST /api/spaces/${SPACE}/agents/a1/stop`,
      `DELETE /api/spaces/${SPACE}/trail`,
      `GET /api/spaces/${SPACE}/shots/s1`,
    ]);
    for (const c of calls) expect(new Headers(c.init?.headers).get('x-needed-invite')).toBe('x');
  });

  it('결과가 아직 없는 묶음은 null, 정리하기 진행 중은 busy', async () => {
    const { fn } = fakeFetch((url) =>
      url.endsWith('/trail')
        ? jsonResponse(409, { error: { code: 'busy', message: '지금 일하는 AI가 끝난 뒤 정리할 수 있습니다' } })
        : jsonResponse(404, { error: { code: 'not_found', message: '없음' } }),
    );
    const opts = { invite: 'x', base: BASE, fetch: fn };
    expect(await getSpace(SPACE, opts)).toBeNull();
    await expect(clearTrail(SPACE, opts)).rejects.toMatchObject({ code: 'busy' });
  });
});

describe('④ localStorage가 없거나 오류여도 깨지지 않는다', () => {
  it('저장소가 없으면 암호는 없고, 저장은 조용히 넘어간다', () => {
    // 시험은 Node에서 돈다. window도 localStorage도 없다
    expect(loadInvite()).toBeNull();
    expect(() => saveInvite('x')).not.toThrow();
    expect(() => clearInvite()).not.toThrow();
  });

  it('저장소가 오류를 내도 깨지지 않는다', () => {
    const broken: InviteStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    expect(loadInvite(broken)).toBeNull();
    expect(() => saveInvite('x', broken)).not.toThrow();
    expect(() => clearInvite(broken)).not.toThrow();
  });

  it('needed.invite.v1에 두고 다시 읽는다. 빈 암호는 없는 것이다', () => {
    const map = new Map<string, string>();
    const mem: InviteStorage = {
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => void map.set(k, v),
      removeItem: (k) => void map.delete(k),
    };
    saveInvite('  초대  ', mem);
    expect([...map.keys()]).toEqual(['needed.invite.v1']);
    expect(loadInvite(mem)).toBe('초대');
    clearInvite(mem);
    expect(loadInvite(mem)).toBeNull();
    map.set('needed.invite.v1', '   ');
    expect(loadInvite(mem)).toBeNull();
  });
});

describe('⑤ 옛 세션에 spaceId가 없으면 새로 만든다', () => {
  const draft = draftFromRequest(EXAMPLE_REQUEST);

  it('없거나 모양이 틀리면 새 UUID', () => {
    const a = parseSession({ draft, swaps: [], planned: true });
    const b = parseSession({ draft, swaps: [], planned: true, spaceId: 'not-a-uuid' });
    expect(isSpaceId(a?.spaceId)).toBe(true);
    expect(isSpaceId(b?.spaceId)).toBe(true);
    expect(a?.spaceId).not.toBe(b?.spaceId);
  });

  it('있으면 그대로 둔다', () => {
    expect(parseSession({ draft, swaps: [], planned: true, spaceId: SPACE })?.spaceId).toBe(SPACE);
  });

  it('새 번호는 매번 다른 UUID다', () => {
    const ids = new Set(Array.from({ length: 50 }, newSpaceId));
    expect(ids.size).toBe(50);
    for (const id of ids) expect(isSpaceId(id)).toBe(true);
  });
});
