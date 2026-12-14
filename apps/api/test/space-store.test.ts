// 여행 묶음 저장소 시험(05의 4-6절 4~6단계, C11, C12). 가짜 시계를 쓴다.
import { describe, expect, it } from 'vitest';
import type { AgentInfo, LookupRequest, LookupResult, LookupTask, TrailStep } from '@needed/lookup';
import { cacheKey, createSpaceStore } from '../src/space-store';

const HOUR = 3_600_000;
const SPACE_A = '11111111-1111-4111-8111-111111111111';
const SPACE_B = '22222222-2222-4222-8222-222222222222';

function clock(start = Date.parse('2026-12-05T01:00:00Z')) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

const request = (over: Partial<LookupRequest> = {}): LookupRequest => ({
  placeId: 'daereungwon',
  place: { name: '대릉원', category: 'sight', city: '경주', address: null, lat: 35.8, lng: 129.2 },
  date: '2026-12-05',
  from: null,
  ...over,
});

const TASKS: LookupTask[] = ['place', 'reviews', 'booking'];

const result = (spaceId: string, over: Partial<LookupResult> = {}): LookupResult => ({
  lookupId: 'l1',
  spaceId,
  agentId: 'agent-1',
  request: request(),
  tasks: TASKS,
  fields: { name: { value: '대릉원', status: 'partial', sourceUrl: 'https://x.test/', quote: '대릉원', checkedAt: '2026-12-05T10:00:00+09:00' } },
  notFound: [],
  blockedHosts: [],
  conflicts: [],
  endedBy: 'reported',
  startedAt: '2026-12-05T10:00:00+09:00',
  finishedAt: '2026-12-05T10:01:00+09:00',
  durationMs: 60_000,
  fromCache: false,
  ...over,
});

const agent = (state: AgentInfo['state'], agentId = 'agent-1'): AgentInfo => ({
  agentId,
  batchId: 'b1',
  placeName: '대릉원',
  placeId: 'daereungwon',
  state,
  startedAt: null,
  finishedAt: null,
});

const step = (seq: number, shotId: string | null, agentId = 'agent-1'): TrailStep => ({
  agentId,
  seq,
  at: '2026-12-05T10:00:00+09:00',
  action: 'navigate',
  label: '페이지 열기',
  url: 'https://x.test/',
  siteLabel: 'x.test',
  outcome: 'done',
  shotId,
});

describe('여행 묶음 저장소', () => {
  it('① 짧은 보관: 기간 안이면 있고, 지나면 없다', () => {
    const c = clock();
    const store = createSpaceStore({ ttlMs: 24 * HOUR, now: c.now });
    store.putResult(result(SPACE_A));
    const hit = store.findCached(SPACE_A, request(), TASKS);
    expect(hit?.fromCache).toBe(true);
    expect(hit?.fields.name?.value).toBe('대릉원');
    c.advance(23 * HOUR);
    expect(store.findCached(SPACE_A, request(), TASKS)).not.toBeNull();
    c.advance(2 * HOUR);
    expect(store.findCached(SPACE_A, request(), TASKS)).toBeNull();
  });

  it('① 보고로 끝난 결과만 짧은 보관에 넣는다. 최근 결과에는 늘 넣는다', () => {
    const store = createSpaceStore({ now: clock().now });
    store.putResult(result(SPACE_A, { endedBy: 'time-limit' }));
    expect(store.findCached(SPACE_A, request(), TASKS)).toBeNull();
    expect(store.getSpace(SPACE_A)?.latest.daereungwon?.endedBy).toBe('time-limit');
  });

  it('① 할 일이나 날짜가 다르면 다른 열쇠다', () => {
    const store = createSpaceStore({ now: clock().now });
    store.putResult(result(SPACE_A));
    expect(store.findCached(SPACE_A, request(), ['booking', 'reviews', 'place'])).not.toBeNull();
    expect(store.findCached(SPACE_A, request(), ['place'])).toBeNull();
    expect(store.findCached(SPACE_A, request({ date: '2026-12-06' }), TASKS)).toBeNull();
    expect(cacheKey(SPACE_A, request(), TASKS)).toBe(`${SPACE_A}|daereungwon|2026-12-05|booking,place,reviews`);
  });

  it('② 다른 묶음의 결과는 짧은 보관에서 나오지 않는다(C12)', () => {
    const store = createSpaceStore({ now: clock().now });
    store.putResult(result(SPACE_A));
    store.putStep(SPACE_A, step(1, null));
    expect(store.findCached(SPACE_B, request(), TASKS)).toBeNull();
    expect(store.getSpace(SPACE_B)).toBeNull();
    expect(store.getTrail(SPACE_B, 'agent-1')).toEqual([]);
  });

  it('③ clearTrail 뒤 걸음과 사진은 없고 결과는 남는다(C11)', () => {
    const store = createSpaceStore({ now: clock().now });
    store.putAgent(SPACE_A, agent('done'));
    const shotId = store.putShot(SPACE_A, 'agent-1', new Uint8Array([1, 2, 3]));
    expect(shotId).not.toBeNull();
    store.putStep(SPACE_A, step(1, shotId));
    store.putResult(result(SPACE_A));
    expect(store.getShot(SPACE_A, shotId as string)).toEqual(new Uint8Array([1, 2, 3]));

    expect(store.clearTrail(SPACE_A)).toEqual({ ok: true });
    expect(store.getTrail(SPACE_A, 'agent-1')).toEqual([]);
    expect(store.getShot(SPACE_A, shotId as string)).toBeNull();
    expect(store.getSpace(SPACE_A)?.latest.daereungwon).toBeDefined();
    expect(store.findCached(SPACE_A, request(), TASKS)).not.toBeNull();
  });

  it('④ 진행 중인 AI가 있으면 clearTrail을 거부한다', () => {
    const store = createSpaceStore({ now: clock().now });
    store.putAgent(SPACE_A, agent('running'));
    store.putStep(SPACE_A, step(1, null));
    expect(store.clearTrail(SPACE_A)).toEqual({ ok: false, reason: 'busy' });
    expect(store.getTrail(SPACE_A, 'agent-1')).toHaveLength(1);
    store.putAgent(SPACE_A, agent('queued', 'agent-2'));
    store.putAgent(SPACE_A, agent('done'));
    expect(store.clearTrail(SPACE_A)).toEqual({ ok: false, reason: 'busy' });
    store.putAgent(SPACE_A, agent('stopped', 'agent-2'));
    expect(store.clearTrail(SPACE_A)).toEqual({ ok: true });
  });

  it('⑤ 묶음당 용량을 넘으면 오래된 사진부터 지우고 걸음에 남긴다', () => {
    const c = clock();
    const store = createSpaceStore({ maxBytesPerSpace: 10, now: c.now });
    const ids: (string | null)[] = [];
    for (let i = 1; i <= 3; i++) {
      const id = store.putShot(SPACE_A, 'agent-1', new Uint8Array(4).fill(i));
      ids.push(id);
      store.putStep(SPACE_A, step(i, id));
      c.advance(1000);
    }
    // 4 + 4 + 4 = 12 > 10 → 첫 사진을 지운다
    expect(store.getShot(SPACE_A, ids[0] as string)).toBeNull();
    expect(store.getShot(SPACE_A, ids[1] as string)).not.toBeNull();
    expect(store.getShot(SPACE_A, ids[2] as string)).not.toBeNull();
    const trail = store.getTrail(SPACE_A, 'agent-1');
    expect(trail[0]?.shotId).toBeNull();
    expect(trail[0]?.label).toBe('페이지 열기 (사진 지움)');
    expect(trail[1]?.shotId).toBe(ids[1]);
    // 다른 묶음은 따로 센다
    expect(store.putShot(SPACE_B, 'agent-9', new Uint8Array(8))).not.toBeNull();
    expect(store.getShot(SPACE_A, ids[1] as string)).not.toBeNull();
    // 한 장이 한도보다 크면 받지 않는다
    expect(store.putShot(SPACE_A, 'agent-1', new Uint8Array(11))).toBeNull();
  });

  it('24시간 쓰지 않은 묶음은 sweep이 통째로 지운다', () => {
    const c = clock();
    const store = createSpaceStore({ ttlMs: 24 * HOUR, now: c.now });
    store.putResult(result(SPACE_A));
    store.putResult(result(SPACE_B));
    c.advance(20 * HOUR);
    store.getSpace(SPACE_B); // 쓰면 기간이 다시 시작된다
    c.advance(5 * HOUR);
    expect(store.sweep()).toBe(1);
    expect(store.getSpace(SPACE_A)).toBeNull();
    expect(store.getSpace(SPACE_B)).not.toBeNull();
  });

  it('getSpace는 AI 목록, 최근 결과, 마지막으로 쓴 때를 준다', () => {
    const store = createSpaceStore({ now: clock().now });
    store.putAgent(SPACE_A, agent('queued'));
    store.putAgent(SPACE_A, { ...agent('running'), startedAt: '2026-12-05T10:00:00+09:00' });
    store.putResult(result(SPACE_A, { request: request({ placeId: null }) }));
    const space = store.getSpace(SPACE_A);
    expect(space?.agents).toHaveLength(1);
    expect(space?.agents[0]?.state).toBe('running');
    expect(Object.keys(space?.latest ?? {})).toEqual(['대릉원|2026-12-05']);
    expect(space?.lastUsedAt).toBe('2026-12-05T10:00:00+09:00');
  });
});
