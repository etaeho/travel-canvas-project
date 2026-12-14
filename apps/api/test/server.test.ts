// apps/api 서버 시험(04의 3절, 9절). 가짜 runBatch로 돈다. 브라우저와 Claude는 쓰지 않는다.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import type { LookupResult, StreamEvent } from '@needed/lookup';
import { createApp, type ApiBatchContext, type ApiRunBatch } from '../src/server';
import { checkInvite, createInviteGuard } from '../src/invite';
import { loadPlaces } from '../src/places';
import { sseWrite } from '../src/sse';
import { createSpaceStore, type SpaceStore } from '../src/space-store';

const CODE = 'test-invite-code-42';
const SPACE = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

const item = (over: Record<string, unknown> = {}) => ({
  placeId: 'gj-daereungwon',
  place: { name: '대릉원·천마총', category: 'sight', city: '경주', address: null, lat: 35.83806, lng: 129.21194 },
  date: '2026-12-05',
  from: null,
  ...over,
});

function result(ctxResult: Partial<LookupResult> = {}): LookupResult {
  return {
    lookupId: 'l1',
    spaceId: SPACE,
    agentId: 'a1',
    request: item() as LookupResult['request'],
    tasks: ['place', 'reviews', 'booking'],
    fields: {},
    notFound: [],
    blockedHosts: [],
    conflicts: [],
    endedBy: 'reported',
    startedAt: '2026-12-05T10:00:00+09:00',
    finishedAt: '2026-12-05T10:01:00+09:00',
    durationMs: 60_000,
    fromCache: false,
    ...ctxResult,
  };
}

/** 정해 둔 이벤트를 차례로 내는 가짜 runBatch */
const scriptedBatch =
  (extra?: (ctx: ApiBatchContext) => Promise<void>): ApiRunBatch =>
  async (batch, ctx) => {
    const agent = { agentId: 'a1', batchId: 'b1', placeName: '대릉원·천마총', placeId: 'gj-daereungwon', startedAt: null, finishedAt: null };
    ctx.onAgent({ ...agent, state: 'queued' });
    ctx.emit({ type: 'agent', agentId: 'a1', placeName: agent.placeName, state: 'queued' });
    ctx.onAgent({ ...agent, state: 'running' });
    ctx.emit({ type: 'agent', agentId: 'a1', placeName: agent.placeName, state: 'running' });
    ctx.emit({ type: 'started', agentId: 'a1', lookupId: 'l1', deadlineAt: '2026-12-05T10:03:00+09:00' });
    const shotId = await ctx.saveShot('a1', new Uint8Array([0xff, 0xd8, 0xff, 0xd9]));
    ctx.emit({ type: 'progress', event: { agentId: 'a1', kind: 'site', label: '경주시 관광 안내 확인 중', host: 'gyeongju.go.kr' } });
    ctx.emit({
      type: 'step',
      step: { agentId: 'a1', seq: 1, at: '2026-12-05T10:00:01+09:00', action: 'navigate', label: '페이지 열기', url: 'https://gyeongju.go.kr/', siteLabel: '경주시 관광 안내', outcome: 'done', shotId },
    });
    await extra?.(ctx);
    const final = await ctx.finalize(result({ spaceId: batch.spaceId }));
    ctx.emit({ type: 'result', agentId: 'a1', result: final });
    ctx.onAgent({ ...agent, state: 'done' });
    ctx.emit({ type: 'agent', agentId: 'a1', placeName: agent.placeName, state: 'done' });
    ctx.emit({ type: 'batch-done', done: 1, failed: 0, stopped: 0 });
  };

let server: Server | null = null;
afterEach(async () => {
  server?.closeAllConnections();
  await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
  server = null;
});

interface StartOptions {
  runBatch?: ApiRunBatch;
  inviteCode?: string;
  store?: SpaceStore;
  stopped?: string[];
  aiAvailable?: boolean;
}

async function start(opts: StartOptions = {}) {
  const store = opts.store ?? createSpaceStore();
  const stopped = opts.stopped ?? [];
  const app = createApp({
    runBatch: opts.runBatch ?? scriptedBatch(),
    pool: { stop: (id) => (stopped.push(id), true) },
    store,
    inviteCode: 'inviteCode' in opts ? opts.inviteCode : CODE,
    places: loadPlaces(),
    aiAvailable: opts.aiAvailable,
  });
  server = createServer(app);
  await new Promise<void>((r) => server?.listen(0, '127.0.0.1', () => r()));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { base, store, stopped };
}

const headers = (invite: string | null = CODE) => ({
  'content-type': 'application/json',
  accept: 'text/event-stream',
  ...(invite === null ? {} : { 'x-needed-invite': invite }),
});

/** SSE 응답을 끝까지 읽어 이벤트 목록으로 */
async function readEvents(res: Response): Promise<StreamEvent[]> {
  const text = await res.text();
  return text
    .split('\n\n')
    .map((block) => block.split('\n').find((l) => l.startsWith('data: ')))
    .filter((l): l is string => l !== undefined)
    .map((l) => JSON.parse(l.slice(6)) as StreamEvent);
}

const post = (base: string, body: unknown, invite: string | null = CODE, signal?: AbortSignal) =>
  fetch(`${base}/api/lookups`, { method: 'POST', headers: headers(invite), body: JSON.stringify(body), signal });

describe('apps/api 서버', () => {
  it('① 암호가 없거나 틀리면 401(묶음, 사진 주소 포함)', async () => {
    for (const invite of [null, 'wrong-code']) {
      // 틀린 횟수가 쌓여 막히지 않게 경우마다 서버를 새로 띄운다
      await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
      const { base, store } = await start();
      const shotId = store.putShot(SPACE, 'a1', new Uint8Array([1]));
      const lookups = await post(base, { spaceId: SPACE, items: [item()] }, invite);
      expect(lookups.status).toBe(401);
      expect(await lookups.json()).toEqual({ error: { code: 'bad_invite', message: '초대 암호가 맞지 않습니다' } });
      for (const path of [`/api/spaces/${SPACE}`, `/api/spaces/${SPACE}/agents/a1/trail`, `/api/spaces/${SPACE}/shots/${shotId}`]) {
        const res = await fetch(`${base}${path}`, { headers: headers(invite) });
        expect(res.status).toBe(401);
      }
      const del = await fetch(`${base}/api/spaces/${SPACE}/trail`, { method: 'DELETE', headers: headers(invite) });
      expect(del.status).toBe(401);
      const stop = await fetch(`${base}/api/spaces/${SPACE}/agents/a1/stop`, { method: 'POST', headers: headers(invite) });
      expect(stop.status).toBe(401);
      const health = await fetch(`${base}/api/health`);
      expect(health.status).toBe(200);
      expect(await health.json()).toEqual({ ok: true });
    }
  });

  it('없는 주소는 404', async () => {
    const { base } = await start();
    const health = await fetch(`${base}/api/nothing`, { headers: headers() });
    expect(health.status).toBe(404);
  });

  it('② 서버 암호가 없으면 모두 거절한다', async () => {
    for (const inviteCode of [undefined, '', '   ']) {
      const { base } = await start({ inviteCode });
      for (const invite of [null, '', 'anything', 'undefined']) {
        expect((await post(base, { spaceId: SPACE, items: [item()] }, invite)).status).toBe(401);
      }
      await new Promise<void>((r) => server?.close(() => r()));
      server = null;
    }
    expect(checkInvite(undefined, undefined)).toBe(false);
    expect(checkInvite('', '')).toBe(false);
    expect(checkInvite(CODE, CODE)).toBe(true);
    expect(checkInvite(`${CODE}x`, CODE)).toBe(false);
  });

  it('③ 이벤트가 차례대로 오고 저장소에 들어간다', async () => {
    const { base, store } = await start();
    const res = await post(base, { spaceId: SPACE, items: [item()] });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const events = await readEvents(res);
    expect(events.map((e) => (e.type === 'agent' ? `agent:${e.state}` : e.type))).toEqual([
      'agent:queued',
      'agent:running',
      'started',
      'progress',
      'step',
      'result',
      'agent:done',
      'batch-done',
    ]);
    const space = store.getSpace(SPACE);
    expect(space?.agents.map((a) => a.state)).toEqual(['done']);
    expect(space?.latest['gj-daereungwon']?.endedBy).toBe('reported');
    const trail = await fetch(`${base}/api/spaces/${SPACE}/agents/a1/trail`, { headers: headers() });
    const steps = ((await trail.json()) as { steps: { shotId: string }[] }).steps;
    expect(steps).toHaveLength(1);
    const shot = await fetch(`${base}/api/spaces/${SPACE}/shots/${steps[0]?.shotId}`, { headers: headers() });
    expect(shot.status).toBe(200);
    expect(shot.headers.get('content-type')).toBe('image/jpeg');
    expect(shot.headers.get('cache-control')).toBe('no-store');
    expect(shot.headers.get('content-disposition')).toBe('inline');
    expect(new Uint8Array(await shot.arrayBuffer())).toEqual(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]));
    // 다른 묶음에서는 보이지 않는다(C12)
    const other = await fetch(`${base}/api/spaces/${OTHER}/shots/${steps[0]?.shotId}`, { headers: headers() });
    expect(other.status).toBe(404);
    const otherSpace = await fetch(`${base}/api/spaces/${OTHER}`, { headers: headers() });
    expect(otherSpace.status).toBe(404);
    const got = await fetch(`${base}/api/spaces/${SPACE}`, { headers: headers() });
    expect(((await got.json()) as { agents: unknown[] }).agents).toHaveLength(1);
  });

  it('③ 요청 모양이 틀리면 400, AI가 없으면 503', async () => {
    const { base } = await start();
    const bad = [
      { spaceId: 'not-a-uuid', items: [item()] },
      { spaceId: SPACE, items: [] },
      { spaceId: SPACE, items: Array.from({ length: 31 }, () => item()) },
      { spaceId: SPACE, items: [item({ date: '12월 5일' })] },
      { spaceId: SPACE, items: [item({ place: { name: '', category: 'sight', city: '경주', address: null, lat: null, lng: null } })] },
      { spaceId: SPACE, items: [item({ from: { name: 'x', lat: null, lng: null, mode: 'plane' } })] },
      { spaceId: SPACE, items: [item({ tasks: ['hack'] })] },
    ];
    for (const body of bad) {
      const res = await post(base, body);
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe('bad_request');
    }
    const notJson = await fetch(`${base}/api/lookups`, { method: 'POST', headers: headers(), body: '{' });
    expect(notJson.status).toBe(400);
    await new Promise<void>((r) => server?.close(() => r()));
    const noAi = await start({ aiAvailable: false });
    const res = await post(noAi.base, { spaceId: SPACE, items: [item()] });
    expect(res.status).toBe(503);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('no_ai');
  });

  it('④ 요청을 끊으면 모든 AI의 signal이 끊긴다', async () => {
    let aborted: (() => void) | null = null;
    const done = new Promise<void>((r) => (aborted = r));
    const { base } = await start({
      runBatch: async (_batch, ctx) => {
        ctx.emit({ type: 'agent', agentId: 'a1', placeName: 'x', state: 'queued' });
        await new Promise<void>((r) => ctx.signal.addEventListener('abort', () => r(), { once: true }));
        aborted?.();
      },
    });
    const controller = new AbortController();
    const res = await post(base, { spaceId: SPACE, items: [item(), item({ placeId: 'gj-cheomseongdae' })] }, CODE, controller.signal);
    const reader = (res.body as ReadableStream<Uint8Array>).getReader();
    await reader.read();
    controller.abort();
    await expect(done).resolves.toBeUndefined();
  });

  it('⑤ placeId가 있으면 conflicts를 붙인다', async () => {
    const found = { value: '경상북도 경주시 어딘가 1', status: 'partial' as const, sourceUrl: 'https://x.test/', quote: '어딘가 1', checkedAt: '2026-12-05T10:00:00+09:00' };
    const { base } = await start({
      runBatch: async (batch, ctx) => {
        const withPlace = await ctx.finalize(result({ spaceId: batch.spaceId, fields: { address: found } }));
        const noPlace = await ctx.finalize(result({ spaceId: batch.spaceId, request: item({ placeId: null }) as LookupResult['request'], fields: { address: found } }));
        ctx.emit({ type: 'result', agentId: 'a1', result: withPlace });
        ctx.emit({ type: 'result', agentId: 'a2', result: noPlace });
      },
    });
    const events = await readEvents(await post(base, { spaceId: SPACE, items: [item()] }));
    const results = events.flatMap((e) => (e.type === 'result' ? [e.result] : []));
    expect(results[0]?.conflicts).toHaveLength(1);
    expect(results[0]?.conflicts[0]?.field).toBe('address');
    expect(results[0]?.conflicts[0]?.ours.value).toBe('경상북도 경주시 황남동 계림로 14');
    expect(results[1]?.conflicts).toEqual([]);
  });

  it('③ 짧은 보관은 같은 묶음에서만 찾는다', async () => {
    const store = createSpaceStore();
    store.putResult(result());
    let seen: (LookupResult | null)[] = [];
    const { base } = await start({
      store,
      runBatch: async (batch, ctx) => {
        seen = batch.items.map((req) => ctx.findCached(req, ['place', 'reviews', 'booking']));
      },
    });
    await readEvents(await post(base, { spaceId: SPACE, items: [item()] }));
    expect(seen[0]?.fromCache).toBe(true);
    await readEvents(await post(base, { spaceId: OTHER, items: [item()] }));
    expect(seen[0]).toBeNull();
  });

  it('⑥ 정리하기: 진행 중이면 409, 끝났으면 200', async () => {
    const store = createSpaceStore();
    const { base } = await start({ store });
    const agent = { agentId: 'a1', batchId: 'b1', placeName: 'x', placeId: null, startedAt: null, finishedAt: null };
    store.putAgent(SPACE, { ...agent, state: 'running' });
    store.putStep(SPACE, { agentId: 'a1', seq: 1, at: '', action: 'navigate', label: '', url: null, siteLabel: null, outcome: 'done', shotId: null });
    const busy = await fetch(`${base}/api/spaces/${SPACE}/trail`, { method: 'DELETE', headers: headers() });
    expect(busy.status).toBe(409);
    expect(((await busy.json()) as { error: { code: string } }).error.code).toBe('busy');
    store.putAgent(SPACE, { ...agent, state: 'done' });
    const ok = await fetch(`${base}/api/spaces/${SPACE}/trail`, { method: 'DELETE', headers: headers() });
    expect(ok.status).toBe(200);
    expect(store.getTrail(SPACE, 'a1')).toEqual([]);
  });

  it('AI 하나 멈추기는 그 묶음의 AI만 멈춘다', async () => {
    const store = createSpaceStore();
    const { base, stopped } = await start({ store });
    store.putAgent(SPACE, { agentId: 'a1', batchId: 'b1', placeName: 'x', placeId: null, state: 'running', startedAt: null, finishedAt: null });
    const ok = await fetch(`${base}/api/spaces/${SPACE}/agents/a1/stop`, { method: 'POST', headers: headers() });
    expect(ok.status).toBe(200);
    const other = await fetch(`${base}/api/spaces/${OTHER}/agents/a1/stop`, { method: 'POST', headers: headers() });
    expect(other.status).toBe(404);
    expect(stopped).toEqual(['a1']);
  });

  it('⑥-2 암호를 여러 번 틀리면 잠시 막힌다(W-F10)', async () => {
    const { base } = await start();
    for (let i = 0; i < 10; i++) expect((await post(base, { spaceId: SPACE, items: [item()] }, `wrong-${i}`)).status).toBe(401);
    const locked = await post(base, { spaceId: SPACE, items: [item()] }, CODE);
    expect(locked.status).toBe(429);
    expect(((await locked.json()) as { error: { code: string } }).error.code).toBe('bad_invite');
    expect((await fetch(`${base}/api/health`)).status).toBe(200);
  });

  it('⑥-2 막힘은 10분 뒤 풀리고, 맞히면 센 것을 지운다', () => {
    let t = 0;
    const guard = createInviteGuard({ code: CODE, now: () => t });
    for (let i = 0; i < 9; i++) expect(guard.check('1.2.3.4', 'x')).toBe('bad');
    expect(guard.check('1.2.3.4', CODE)).toBe('ok');
    for (let i = 0; i < 9; i++) expect(guard.check('1.2.3.4', 'x')).toBe('bad');
    expect(guard.check('1.2.3.4', 'x')).toBe('bad');
    expect(guard.check('1.2.3.4', CODE)).toBe('locked');
    expect(guard.check('5.6.7.8', CODE)).toBe('ok');
    t += 10 * 60_000;
    expect(guard.check('1.2.3.4', CODE)).toBe('ok');
  });

  it('sseWrite는 event와 data 줄을 쓴다', () => {
    const chunks: string[] = [];
    sseWrite({ write: (c: string) => (chunks.push(c), true) }, 'agent', { a: 1 });
    expect(chunks.join('')).toBe('event: agent\ndata: {"a":1}\n\n');
  });
});
