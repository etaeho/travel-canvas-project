// 카카오모빌리티 길찾기 시험(04의 8절, 05의 4-1절 6단계). 진짜 카카오를 부르지 않는다.
// fixtures/*.json은 손으로 지은 가짜 응답이다. 모양은 scripts/geocode.mjs의 kakaoDrive가 읽는 칸을 따랐다.
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { LookupRequest, RunLog, StreamEvent } from '@needed/lookup';
import { createFakeRunner } from '../../src/browser/fake-runner';
import { createFakeClient } from '../../src/claude/fake';
import { createRateLimiter } from '../../src/guard/rate-limit';
import { writeRunLog } from '../../src/log/run-log';
import { KAKAO_DIRECTIONS_URL, kakaoDriveTime, kakaoRouteTask } from '../../src/route/kakao';
import { runLookup } from '../../src/run-lookup';
import { fixtureRoutes } from '../../src/fixtures/index';
import { report, turn } from '../agent/scripts/helpers';

const KEY = 'fake-kakao-key-0123456789';
const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8');

const FROM = { name: '대릉원', lat: 35.835, lng: 129.2105, mode: 'car' as const };
const TO = { lat: 35.8347, lng: 129.219 };

interface Call {
  url: string;
  headers: Record<string, string>;
}

/** 가짜 fetch. 부른 주소와 머리글을 모은다 */
function fakeFetch(respond: () => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), headers: Object.fromEntries(new Headers(init?.headers).entries()) });
    return respond();
  };
  return { fetch: fetch as typeof globalThis.fetch, calls };
}

const json = (body: string, status = 200) => new Response(body, { status, headers: { 'content-type': 'application/json' } });

describe('kakaoDriveTime', () => {
  it('① 성공하면 분·미터·차·kakao-mobility를 돌려준다', async () => {
    const f = fakeFetch(() => json(fixture('ok')));
    const out = await kakaoDriveTime({ from: FROM, to: TO, key: KEY, fetch: f.fetch });
    expect(out).toEqual({ ok: true, value: { minutes: 7, meters: 2431, mode: 'car', source: 'kakao-mobility' } });
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]?.url).toBe(`${KAKAO_DIRECTIONS_URL}?origin=129.2105,35.835&destination=129.219,35.8347`);
    expect(f.calls[0]?.headers.authorization).toBe(`KakaoAK ${KEY}`);
  });

  it('② 키가 없으면 부르지 않는다', async () => {
    const f = fakeFetch(() => json(fixture('ok')));
    expect(await kakaoDriveTime({ from: FROM, to: TO, key: '', fetch: f.fetch })).toEqual({ ok: false, reason: 'no-key' });
    expect(await kakaoDriveTime({ from: FROM, to: TO, key: undefined, fetch: f.fetch })).toEqual({ ok: false, reason: 'no-key' });
    expect(f.calls).toHaveLength(0);
  });

  it('② 좌표가 없으면 부르지 않는다', async () => {
    const f = fakeFetch(() => json(fixture('ok')));
    expect(await kakaoDriveTime({ from: { ...FROM, lat: null }, to: TO, key: KEY, fetch: f.fetch })).toEqual({ ok: false, reason: 'no-coords' });
    expect(await kakaoDriveTime({ from: FROM, to: { lat: 35.8, lng: null }, key: KEY, fetch: f.fetch })).toEqual({ ok: false, reason: 'no-coords' });
    expect(f.calls).toHaveLength(0);
  });

  it('② HTTP 오류, 길 없음, 모양 틀림, 연결 실패는 이유만 돌려준다', async () => {
    const cases: [() => Response | Promise<Response>, string][] = [
      [() => json(fixture('unauthorized'), 401), 'http-error'],
      [() => json(fixture('no-route')), 'no-route'],
      [() => json('{"routes":[]}'), 'no-route'],
      [() => json('그냥 글'), 'bad-response'],
      [() => json('{"routes":[{"result_code":0,"summary":{"distance":"x"}}]}'), 'bad-response'],
      [() => Promise.reject(new TypeError(`fetch failed for key ${KEY}`)), 'network'],
    ];
    for (const [respond, reason] of cases) {
      const out = await kakaoDriveTime({ from: FROM, to: TO, key: KEY, fetch: fakeFetch(respond).fetch });
      expect(out).toEqual({ ok: false, reason });
      expect(JSON.stringify(out)).not.toContain(KEY);
    }
  });

  it('걷기와 길찾기 없는 할 일에는 부르지 않는다', async () => {
    const f = fakeFetch(() => json(fixture('ok')));
    const task = kakaoRouteTask({ key: KEY, fetch: f.fetch });
    const req = request({ from: { ...FROM, mode: 'walk' } });
    expect(await task(req, ['place', 'route'], new AbortController().signal)).toBeNull();
    expect(await task(request(), ['place'], new AbortController().signal)).toBeNull();
    expect(f.calls).toHaveLength(0);
  });
});

function request(over: Partial<LookupRequest> = {}): LookupRequest {
  return {
    placeId: null,
    place: { name: '첨성대', category: 'sight', city: '경주', address: null, lat: TO.lat, lng: TO.lng },
    date: '2026-12-05',
    from: FROM,
    tasks: ['place', 'route'],
    ...over,
  };
}

let tmp: string | null = null;
afterEach(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
  tmp = null;
  delete process.env.KAKAO_REST_API_KEY;
});

async function lookup(respond: () => Response | Promise<Response>, key: string | undefined = KEY) {
  const f = fakeFetch(respond);
  const fake = createFakeClient([turn([report([], ['주차'])])]);
  const events: StreamEvent[] = [];
  const logs: RunLog[] = [];
  tmp = mkdtempSync(join(tmpdir(), 'kakao-log-'));
  const dir = tmp;
  const out = await runLookup(request(), {
    runner: createFakeRunner({ routes: fixtureRoutes() }),
    limiter: createRateLimiter({ minIntervalMs: 0 }),
    client: fake,
    spaceId: '11111111-1111-4111-8111-111111111111',
    batchId: 'b',
    agentId: 'a',
    emit: (e) => events.push(e),
    signal: new AbortController().signal,
    writeLog: (log) => {
      logs.push(log);
      writeRunLog(log, dir);
    },
    kakao: { key, fetch: f.fetch },
    now: () => new Date('2026-12-05T01:00:00Z'),
  });
  const written = readdirSync(dir).map((name) => readFileSync(join(dir, name), 'utf8')).join('\n');
  return { ...out, events, logs, fake, calls: f.calls, written };
}

describe('runLookup과 길찾기', () => {
  it('① 성공 → travel 칸, kakao-mobility, route가 Claude 할 일에서 빠진다', async () => {
    const r = await lookup(() => json(fixture('ok')));
    expect(r.result.fields.travel).toEqual({
      value: { minutes: 7, meters: 2431, mode: 'car', source: 'kakao-mobility' },
      status: 'unverified',
      sourceUrl: null,
      quote: null,
      checkedAt: '2026-12-05T10:00:00+09:00',
    });
    const message = r.fake.calls[0]?.messages[0]?.content as string;
    expect(message).not.toContain('길찾기');
    expect(message).toContain('장소 찾기와 확인');
    expect(r.result.tasks).toEqual(['place', 'route']);
    expect(r.events.filter((e) => e.type === 'progress')).toEqual([
      { type: 'progress', event: { agentId: 'a', kind: 'task-done', label: '길찾기 확인' } },
    ]);
    expect(r.result.endedBy).toBe('reported');
  });

  it('① 할 일이 길찾기뿐이면 Claude를 부르지 않는다', async () => {
    const f = fakeFetch(() => json(fixture('ok')));
    const fake = createFakeClient([]);
    const out = await runLookup(request({ tasks: ['route'] }), {
      runner: createFakeRunner({ routes: fixtureRoutes() }),
      limiter: createRateLimiter({ minIntervalMs: 0 }),
      client: fake,
      spaceId: 's',
      batchId: 'b',
      agentId: 'a',
      emit: () => undefined,
      signal: new AbortController().signal,
      writeLog: () => undefined,
      kakao: { key: KEY, fetch: f.fetch },
    });
    expect(out.result.endedBy).toBe('reported');
    expect(out.result.fields.travel?.value?.source).toBe('kakao-mobility');
    expect(fake.calls).toHaveLength(0);
    expect(out.log.claude.calls).toBe(0);
  });

  it('② 키 없음, 오류, 좌표 없음 → route가 Claude 할 일에 남는다', async () => {
    for (const [respond, key] of [
      [() => json(fixture('ok')), ''],
      [() => json(fixture('unauthorized'), 401), KEY],
      [() => json(fixture('no-route')), KEY],
    ] as const) {
      const r = await lookup(respond, key);
      const message = r.fake.calls[0]?.messages[0]?.content as string;
      expect(message).toContain('길찾기');
      expect(r.result.fields.travel).toBeUndefined();
      expect(r.events.some((e) => e.type === 'progress' && e.event.kind === 'task-done')).toBe(false);
      rmSync(tmp as string, { recursive: true, force: true });
      tmp = null;
    }
  });

  it('③ 키가 기록, 이벤트, 결과 어디에도 없다', async () => {
    process.env.KAKAO_REST_API_KEY = KEY;
    for (const respond of [() => json(fixture('ok')), () => json(fixture('unauthorized'), 401), () => Promise.reject(new Error(KEY))]) {
      const r = await lookup(respond);
      expect(r.calls[0]?.headers.authorization).toBe(`KakaoAK ${KEY}`);
      expect(r.written).not.toBe('');
      expect(r.written).not.toContain(KEY);
      expect(JSON.stringify(r.logs)).not.toContain(KEY);
      expect(JSON.stringify(r.events)).not.toContain(KEY);
      expect(JSON.stringify(r.result)).not.toContain(KEY);
      expect(JSON.stringify(r.fake.calls)).not.toContain(KEY);
      expect(r.calls[0]?.url).not.toContain(KEY);
      rmSync(tmp as string, { recursive: true, force: true });
      tmp = null;
    }
  });
});
