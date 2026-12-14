/// <reference types="node" />
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Conflict, FieldValue, HoursValue } from '@needed/lookup';
import { EXAMPLE_REQUEST, PLACES, START_PREFS, TRAVEL_TABLE } from '../data';
import { draftFromRequest } from './draft';
import { applyOverrides, chosenSide, overrideFromConflict, setOverride, type PlaceOverrides } from './overrides';
import { buildPlan } from './plan';
import { parseSession } from './session';

const DATA_DIR = join(__dirname, '../../../../data/gyeongju');
const hashData = () =>
  Object.fromEntries(
    readdirSync(DATA_DIR)
      .sort()
      .map((f) => [f, createHash('sha256').update(readFileSync(join(DATA_DIR, f))).digest('hex')]),
  );

const MUSEUM = 'gj-national-museum';
const museum = PLACES.find((p) => p.id === MUSEUM)!;
const AT = '2026-12-14T21:10:05+09:00';

/** 가짜 공식 안내에서 찾은 값: 토요일만 09:00~21:00 */
const SAT_LATE: HoursValue = {
  hours: [
    { days: [0, 1, 2, 3, 4, 5], open: '10:00', close: '18:00' },
    { days: [6], open: '09:00', close: '21:00' },
  ],
  text: '일~금 10:00~18:00, 토 09:00~21:00',
};
const found = (value: unknown, status: FieldValue<unknown>['status'] = 'verified'): FieldValue<unknown> => ({
  value,
  status,
  sourceUrl: 'https://gyeongju.museum.go.kr/kor/html/sub01/0101.html',
  quote: '토요일 09:00~21:00',
  checkedAt: AT,
});
const hoursConflict: Conflict = {
  field: 'hours',
  ours: { value: museum.hours, status: museum.verification.status, sources: museum.verification.sources },
  found: found(SAT_LATE),
};

/** 토요일 저녁에 박물관을 넣은 여행. 니디드 데이터로는 18:00에 닫아 영업시간 밖이다 */
const draft = draftFromRequest({
  ...EXAMPLE_REQUEST,
  mustVisit: [],
  fixed: [{ placeId: MUSEUM, date: '2026-12-05', start: '19:00', end: '20:00' }],
});
const museumItem = (places = PLACES) =>
  buildPlan(draft, START_PREFS, [], places, TRAVEL_TABLE)
    .plan.days.find((d) => d.date === '2026-12-05')!
    .items.find((i) => i.placeId === MUSEUM)!;

describe('① 국립경주박물관 토요일 21:00을 고르면 그 일정의 해당 항목이 바뀐다', () => {
  it('고르기 전에는 영업시간 밖, 고른 뒤에는 그대로 간다(planTrip 결과로)', () => {
    expect(museumItem().status).toBe('afterHours');
    const overrides = setOverride({}, MUSEUM, overrideFromConflict(hoursConflict));
    const places = applyOverrides(PLACES, overrides);
    expect(museumItem(places).status).toBe('ok');
  });

  it('덮어쓴 장소는 고른 값과 그 상태, 출처를 갖는다', () => {
    const overrides = setOverride({}, MUSEUM, overrideFromConflict(hoursConflict));
    const after = applyOverrides(PLACES, overrides).find((p) => p.id === MUSEUM)!;
    expect(after.hours).toEqual(SAT_LATE.hours);
    expect(after.verification.status).toBe('verified');
    expect(after.verification.sources[0]).toBe('https://gyeongju.museum.go.kr/kor/html/sub01/0101.html');
    expect(after.verification.checkedAt).toBe('2026-12-14');
    // 다른 장소는 같은 객체 그대로
    const other = PLACES.find((p) => p.id !== MUSEUM)!;
    expect(applyOverrides(PLACES, overrides).find((p) => p.id === other.id)).toBe(other);
  });

  it('여러 값을 고르면 상태는 가장 낮은 것. 니디드 값으로 돌리면 그 줄만 빠진다', () => {
    let o: PlaceOverrides = setOverride({}, MUSEUM, overrideFromConflict(hoursConflict));
    o = setOverride(o, MUSEUM, overrideFromConflict({ field: 'address', ours: hoursConflict.ours, found: found('경상북도 경주시 일정로 186-1', 'partial') }));
    o = setOverride(o, MUSEUM, overrideFromConflict({ field: 'closedDays', ours: hoursConflict.ours, found: found([1]) }));
    const after = applyOverrides(PLACES, o).find((p) => p.id === MUSEUM)!;
    expect(after.address).toBe('경상북도 경주시 일정로 186-1');
    expect(after.closedDays).toEqual([1]);
    expect(after.verification.status).toBe('partial');
    expect(chosenSide(o, MUSEUM, hoursConflict)).toBe('found');
    o = setOverride(o, MUSEUM, { field: 'hours', remove: true });
    expect(chosenSide(o, MUSEUM, hoursConflict)).toBe('ours');
    expect(applyOverrides(PLACES, o).find((p) => p.id === MUSEUM)!.hours).toEqual(museum.hours);
    o = setOverride(setOverride(o, MUSEUM, { field: 'address', remove: true }), MUSEUM, { field: 'closedDays', remove: true });
    expect(o).toEqual({});
  });

  it('바꿔 둔 대안은 지금처럼 다시 적용한다', () => {
    const example = draftFromRequest(EXAMPLE_REQUEST);
    const fresh = buildPlan(example, START_PREFS, [], PLACES, TRAVEL_TABLE);
    const day = fresh.plan.days.find((d) => d.items.some((i) => !i.mine && !i.fixed && i.alternatives.length > 0))!;
    const item = day.items.find((i) => !i.mine && !i.fixed && i.alternatives.length > 0)!;
    const swap = { date: day.date, fromPlaceId: item.placeId, toPlaceId: item.alternatives[0]!.placeId };
    const places = applyOverrides(PLACES, setOverride({}, MUSEUM, overrideFromConflict(hoursConflict)));
    expect(buildPlan(example, START_PREFS, [swap], places, TRAVEL_TABLE).applied).toEqual([swap]);
  });

  it('값 모양이 틀린 충돌은 고를 수 없다', () => {
    expect(overrideFromConflict({ ...hoursConflict, found: found(null) })).toBeNull();
    expect(overrideFromConflict({ ...hoursConflict, found: found({ text: 'x' }) })).toBeNull();
    expect(overrideFromConflict({ field: 'closedDays', ours: hoursConflict.ours, found: found(['월']) })).toBeNull();
  });
});

describe('② 원래 PLACES 배열은 그대로', () => {
  it('덮어써도 원본 배열과 장소 객체가 바뀌지 않는다', () => {
    const before = JSON.stringify(PLACES);
    const overrides = setOverride({}, MUSEUM, overrideFromConflict(hoursConflict));
    const out = applyOverrides(PLACES, overrides);
    out.find((p) => p.id === MUSEUM)!.verification.sources.push('x');
    expect(JSON.stringify(PLACES)).toBe(before);
    expect(out).not.toBe(PLACES);
    expect(applyOverrides(PLACES, {})).toBe(PLACES);
  });
});

describe('③ data/ 파일 변화 없음', () => {
  it('고르고 다시 짜도 data/gyeongju 파일은 같다', () => {
    const before = hashData();
    const overrides = setOverride({}, MUSEUM, overrideFromConflict(hoursConflict));
    museumItem(applyOverrides(PLACES, overrides));
    expect(hashData()).toEqual(before);
  });
});

describe('④ 옛 세션도 읽힌다', () => {
  const base = { draft: draftFromRequest(EXAMPLE_REQUEST), swaps: [], planned: true, spaceId: '6f1f5c1e-8a51-4c43-9d3c-2b6f7d0c4a11' };
  it('placeOverrides가 없으면 빈 값', () => {
    expect(parseSession(base)?.placeOverrides).toEqual({});
  });
  it('고른 값을 저장했다 다시 읽는다. 모양이 틀린 것은 뺀다', () => {
    const overrides = setOverride({}, MUSEUM, overrideFromConflict(hoursConflict));
    const round = parseSession(JSON.parse(JSON.stringify({ ...base, placeOverrides: overrides })));
    expect(round?.placeOverrides).toEqual(overrides);
    const messy = parseSession({
      ...base,
      placeOverrides: { [MUSEUM]: { hours: { value: 'x', status: 'verified' }, address: { value: '주소', status: 'odd' } }, other: 3 },
    });
    expect(messy?.placeOverrides).toEqual({});
  });
});
