import { describe, expect, it } from 'vitest';
import type { LookupResult, StreamEvent, TrailStep } from '@needed/lookup';
import { EXAMPLE_REQUEST, PLACES, START_PREFS, TRAVEL_TABLE } from '../data';
import { draftFromRequest } from '../lib/draft';
import { buildPlan } from '../lib/plan';
import {
  batchCounts,
  batchItemsFromPlan,
  batchSummary,
  defaultSelection,
  initBatch,
  mergeSteps,
  reduceBatch,
  rowStatus,
  type BatchState,
} from './batch';

const built = buildPlan(draftFromRequest(EXAMPLE_REQUEST), START_PREFS, [], PLACES, TRAVEL_TABLE);
const plan = built.plan;
const request = built.ctx.request;
const items = batchItemsFromPlan(plan, request, PLACES);

function result(placeId: string, over: Partial<LookupResult> = {}): LookupResult {
  const place = PLACES.find((p) => p.id === placeId)!;
  return {
    lookupId: `l-${placeId}`,
    spaceId: 's',
    agentId: `a-${placeId}`,
    request: {
      placeId,
      place: { name: place.name, category: place.category, city: '경주', address: null, lat: null, lng: null },
      date: '2026-12-05',
      from: null,
    },
    tasks: ['place'],
    fields: { name: { value: place.name, status: 'verified', sourceUrl: 'https://x.go.kr', quote: place.name, checkedAt: '2026-12-14T21:00:00+09:00' } },
    notFound: [],
    blockedHosts: [],
    conflicts: [],
    endedBy: 'reported',
    startedAt: '2026-12-14T21:00:00+09:00',
    finishedAt: '2026-12-14T21:01:00+09:00',
    durationMs: 60000,
    fromCache: false,
    ...over,
  };
}

const step = (agentId: string, seq: number): TrailStep => ({
  agentId,
  seq,
  at: `2026-12-14T21:10:0${seq}+09:00`,
  action: 'navigate',
  label: '페이지 열기',
  url: 'https://www.gyeongju.go.kr/',
  siteLabel: '경주시 관광 안내',
  outcome: 'done',
  shotId: `s${seq}`,
});

describe('① 경주 예시 일정에서 항목 수와 from', () => {
  it('일정의 장소마다 하나. 숙소는 일정에 두 번 나와도 하나', () => {
    const inPlan = new Set(plan.days.flatMap((d) => d.items.map((i) => i.placeId)));
    expect(items).toHaveLength(inPlan.size);
    expect(items.filter((i) => i.stay).map((i) => i.request.placeId)).toEqual([request.stayId]);
    // 예시 여행의 시간 정한 다섯 곳이 모두 들어 있다
    for (const f of EXAMPLE_REQUEST.fixed) expect(items.some((i) => i.request.placeId === f.placeId && i.request.date === f.date)).toBe(true);
  });

  it('그날 첫 장소는 from이 없고, 나머지는 그날 바로 앞 장소에서 온다', () => {
    const first = new Set<string>();
    for (const day of plan.days) {
      day.items.forEach((item, i) => {
        // 두 번째로 나온 같은 장소는 목록에 없다
        if (first.has(item.placeId)) return;
        first.add(item.placeId);
        const got = items.find((x) => x.request.placeId === item.placeId && x.request.date === day.date)!;
        if (i === 0) {
          expect(got.request.from).toBeNull();
          return;
        }
        const prev = day.items[i - 1]!;
        const prevPlace = PLACES.find((p) => p.id === prev.placeId)!;
        expect(got.request.from).toEqual({ name: prevPlace.name, lat: prevPlace.lat, lng: prevPlace.lng, mode: item.legFromPrev?.mode ?? 'car' });
      });
    }
    // 토요일: 대릉원 → 영양숯불갈비 → 동궁과 월지
    const galbi = items.find((x) => x.request.placeId === 'gj-yeongyang-sutbul-galbi')!;
    expect(galbi.request.from?.name).toBe('대릉원·천마총');
    expect(galbi.request.date).toBe('2026-12-05');
  });

  it('숙소는 처음 나오는 날(첫날 저녁), 그날 앞 장소에서. 도시는 여행의 도시', () => {
    const stay = items.find((i) => i.stay)!;
    expect(stay.request.date).toBe(request.startDate);
    expect(stay.request.from?.name).toBe('동궁과 월지');
    for (const i of items) expect(i.request.place.city).toBe('경주');
  });

  it('고른 숙소가 일정에 없으면 첫날, 앞 장소 없이 더한다', () => {
    const noStay = { ...plan, days: plan.days.map((d) => ({ ...d, items: d.items.filter((i) => i.category !== 'stay') })) };
    const got = batchItemsFromPlan(noStay, request, PLACES);
    const stay = got.find((i) => i.stay)!;
    expect(stay.request.placeId).toBe(request.stayId);
    expect(stay.request.date).toBe(request.startDate);
    expect(stay.request.from).toBeNull();
  });

  it('같은 장소가 두 번 나오면 한 번만 알아본다', () => {
    const twice = { ...plan, days: [plan.days[0]!, { ...plan.days[0]!, date: '2026-12-06' }] };
    const got = batchItemsFromPlan(twice, { ...request, stayId: null }, PLACES);
    expect(got).toHaveLength(plan.days[0]!.items.length);
    expect(new Set(got.map((g) => g.key)).size).toBe(got.length);
  });
});

describe('② 기본 선택', () => {
  it('숙소는 넣고, 최근 결과가 있는 장소는 뺀다', () => {
    const recent = { 'gj-daereungwon': result('gj-daereungwon') };
    const chosen = defaultSelection(items, recent);
    expect(chosen.has('gj-daereungwon')).toBe(false);
    expect(chosen.has(request.stayId!)).toBe(true);
    expect(chosen.size).toBe(items.length - 1);
  });
  it('최근 결과가 없으면 모두 넣는다', () => {
    expect(defaultSelection(items, {}).size).toBe(items.length);
  });
});

describe('③ 이벤트가 섞여 와도 장소별 상태가 맞다', () => {
  const ev = (e: StreamEvent) => e;
  const events: StreamEvent[] = [
    ev({ type: 'agent', agentId: 'a1', placeName: '대릉원·천마총', state: 'queued' }),
    ev({ type: 'agent', agentId: 'a2', placeName: '영양숯불갈비', state: 'queued' }),
    ev({ type: 'agent', agentId: 'a3', placeName: '동궁과 월지', state: 'queued' }),
    // 짧은 보관에서 꺼낸 결과는 queued 없이 result가 먼저 온다
    ev({ type: 'result', agentId: 'a4', result: result('gj-cheomseongdae', { agentId: 'a4', fromCache: true }) }),
    ev({ type: 'agent', agentId: 'a4', placeName: '첨성대', state: 'done' }),
    ev({ type: 'agent', agentId: 'a2', placeName: '영양숯불갈비', state: 'running' }),
    ev({ type: 'agent', agentId: 'a1', placeName: '대릉원·천마총', state: 'running' }),
    ev({ type: 'progress', event: { agentId: 'a2', kind: 'site', label: '블로그 후기 2곳 읽는 중', host: 'blog.naver.com' } }),
    ev({ type: 'step', step: step('a1', 1) }),
    ev({ type: 'progress', event: { agentId: 'a1', kind: 'blocked', label: '네이버 지도가 막아서 넘어갑니다', host: 'map.naver.com' } }),
    ev({ type: 'step', step: step('a2', 1) }),
    ev({
      type: 'result',
      agentId: 'a1',
      result: result('gj-daereungwon', {
        agentId: 'a1',
        conflicts: [{ field: 'hours', ours: { value: [], status: 'partial', sources: [] }, found: { value: null, status: 'verified', sourceUrl: null, quote: null, checkedAt: null } }],
      }),
    }),
    ev({ type: 'agent', agentId: 'a1', placeName: '대릉원·천마총', state: 'done' }),
    ev({ type: 'agent', agentId: 'a3', placeName: '동궁과 월지', state: 'stopped' }),
  ];
  const state = events.reduce(reduceBatch, initBatch(4));

  it('줄은 처음 본 차례, 상태는 마지막 것', () => {
    expect(state.rows.map((r) => [r.placeName, r.state])).toEqual([
      ['대릉원·천마총', 'done'],
      ['영양숯불갈비', 'running'],
      ['동궁과 월지', 'stopped'],
      ['첨성대', 'done'],
    ]);
  });

  it('줄마다 보일 말', () => {
    const text = state.rows.map((r) => rowStatus(r).text);
    expect(text).toEqual(['끝남 · 결과 보기', '블로그 후기 2곳 읽는 중', '멈췄습니다', '끝남 · 결과 보기']);
    expect(rowStatus(state.rows[0]!).conflict).toBe(true);
    expect(rowStatus(state.rows[0]!).canOpen).toBe(true);
    expect(rowStatus(state.rows[1]!).canStop).toBe(true);
    const queued = reduceBatch(initBatch(1), { type: 'agent', agentId: 'q', placeName: '양동마을', state: 'queued' });
    expect(rowStatus(queued.rows[0]!).text).toBe('기다리는 중');
  });

  it('끝난 수와 전체 수. 아직 다 끝나지 않았다', () => {
    expect(batchCounts(state)).toEqual({ finished: 3, total: 4 });
    expect(state.finished).toBe(false);
    expect(state.steps.map((s) => `${s.agentId}:${s.seq}`)).toEqual(['a1:1', 'a2:1']);
  });

  it('batch-done 뒤 요약 문장', () => {
    const more: StreamEvent[] = [
      { type: 'result', agentId: 'a2', result: result('gj-yeongyang-sutbul-galbi', { agentId: 'a2', fields: {}, endedBy: 'all-blocked' }) },
      { type: 'agent', agentId: 'a2', placeName: '영양숯불갈비', state: 'done' },
      { type: 'batch-done', done: 3, failed: 0, stopped: 1 },
    ];
    const end = more.reduce(reduceBatch, state);
    expect(end.finished).toBe(true);
    expect(rowStatus(end.rows[1]!).text).toBe('찾은 것이 없습니다');
    expect(batchSummary(end)).toBe('4곳 중 2곳 결과가 나왔습니다. 2곳은 찾은 것이 없습니다.');
    expect(batchSummary(reduceBatch(initBatch(1), { type: 'batch-done', done: 0, failed: 0, stopped: 0 }))).toBe(
      '1곳 중 0곳 결과가 나왔습니다. 1곳은 찾은 것이 없습니다.',
    );
  });

  it('거절, 실패, 연결을 끊은 경우', () => {
    let s = reduceBatch(initBatch(2), { type: 'agent', agentId: 'r', placeName: 'A', state: 'running' });
    s = reduceBatch(s, { type: 'result', agentId: 'r', result: result('gj-daereungwon', { agentId: 'r', endedBy: 'refused', fields: {} }) });
    s = reduceBatch(s, { type: 'agent', agentId: 'r', placeName: 'A', state: 'failed' });
    s = reduceBatch(s, { type: 'agent', agentId: 'w', placeName: 'B', state: 'running' });
    expect(rowStatus(s.rows[0]!).text).toBe('이 장소는 AI가 알아보지 못했습니다');
    // 모두 멈추기(연결 끊기): 끝나지 않은 줄은 멈춤
    const cut = reduceBatch(s, { type: 'aborted' });
    expect(cut.rows.map((r) => r.state)).toEqual(['failed', 'stopped']);
    expect(cut.finished).toBe(true);
    // 끊긴 연결은 따로 알린다
    const closed = reduceBatch(s, { type: 'closed' });
    expect(closed.message).toBe('연결이 끊겼습니다');
    expect(closed.rows[1]!.state).toBe('stopped');
  });
});

describe('④ 정리하기 뒤 걸음 목록이 빈다', () => {
  it('받아 둔 걸음과 서버 걸음을 합쳐 보이다가, 정리하기 뒤에는 비어 있다', () => {
    let s: BatchState = initBatch(1);
    s = reduceBatch(s, { type: 'step', step: step('a1', 2) });
    s = reduceBatch(s, { type: 'step', step: step('a1', 3) });
    expect(mergeSteps([step('a1', 1), step('a1', 2)], s.steps, 'a1').map((x) => x.seq)).toEqual([1, 2, 3]);
    s = reduceBatch(s, { type: 'cleared' });
    expect(s.steps).toEqual([]);
    expect(mergeSteps([], s.steps, 'a1')).toEqual([]);
  });
  it('다른 AI의 걸음은 섞이지 않는다', () => {
    expect(mergeSteps([step('a2', 1)], [step('a1', 1)], 'a1').map((x) => x.agentId)).toEqual(['a1']);
  });
});
