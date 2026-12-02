import { describe, expect, it } from 'vitest';
import {
  estimateTravel,
  explainOrder,
  planTrip,
  swapItem,
  type Plan,
  type TravelTable,
} from '../src/index';
import { place, prefs, request } from './fixtures';

const legs = (plan: Plan) =>
  plan.days.flatMap((d) => d.items).flatMap((i) => (i.legFromPrev ? [i.legFromPrev] : []));
const ids = (plan: Plan) => plan.days.flatMap((d) => d.items.map((i) => i.placeId));
const car = prefs({ hasCar: true, maxWalkMin: 10 });

// Synthetic table. The source name is made up on purpose.
const table = (minutes: Record<string, number>, meters?: Record<string, number>): TravelTable => ({
  source: 'test-table',
  minutes,
  meters,
});

describe('travel table', () => {
  const a = place('A', 'sight', 0, 0);
  const b = place('B', 'sight', 0.02, 0); // far beyond a 10-minute walk
  const req = request({ mustVisit: ['A', 'B'] });
  const estimate = estimateTravel(a, b, { mode: 'car' })!;

  it('behaves as before without a table', () => {
    const plan = planTrip(req, car, [a, b]);
    expect(legs(plan)).toEqual([{ ...estimate, overLimit: false }]);
    expect(planTrip(req, car, [a, b], {})).toEqual(plan);
    expect(plan.totals.estimatedLegs).toBe(1);
    expect(explainOrder(plan, 0)).not.toContain('값입니다');
  });

  it('takes the table value over the estimate for a car leg', () => {
    expect(estimate.minutes).not.toBe(17);
    const plan = planTrip(req, car, [a, b], { travelTable: table({ 'A|B': 17 }, { 'A|B': 5432 }) });
    expect(legs(plan)).toEqual([
      { minutes: 17, meters: 5432, mode: 'car', source: 'test-table', overLimit: false },
    ]);
    expect(plan.totals).toMatchObject({ walkMinutes: 0, driveMinutes: 17, estimatedLegs: 0 });
    expect(plan.days[0]!.order.driveMinutes).toBe(17);
  });

  it('looks a pair up in either direction', () => {
    const plan = planTrip(req, car, [a, b], { travelTable: table({ 'B|A': 17 }, { 'B|A': 5432 }) });
    expect(legs(plan)[0]).toMatchObject({ minutes: 17, meters: 5432, source: 'test-table' });
  });

  it('falls back to the car estimate when the pair is missing', () => {
    const plan = planTrip(req, car, [a, b], { travelTable: table({ 'A|Z': 17 }) });
    expect(legs(plan)).toEqual([{ ...estimate, overLimit: false }]);
    expect(plan.totals.estimatedLegs).toBe(1);
  });

  it('keeps the estimated distance when the table has minutes only', () => {
    const plan = planTrip(req, car, [a, b], { travelTable: table({ 'A|B': 17 }) });
    expect(legs(plan)[0]).toMatchObject({ minutes: 17, meters: estimate.meters, source: 'test-table' });
  });

  it('still walks a short leg, estimated from coordinates', () => {
    const near = place('N', 'sight', 0.002, 0);
    const plan = planTrip(request({ mustVisit: ['A', 'N'] }), car, [a, near], {
      travelTable: table({ 'A|N': 9 }),
    });
    expect(legs(plan)).toEqual([{ ...estimateTravel(a, near)!, overLimit: false }]);
    expect(legs(plan)[0]!.mode).toBe('walk');
    expect(plan.totals.estimatedLegs).toBe(1);
  });

  it('treats two places closer than 30 m as a one-minute walk', () => {
    const same = place('S', 'sight', 0, 0);
    const close = place('C', 'sight', 0.0002, 0); // about 22 m
    const t = { travelTable: table({ 'A|S': 4, 'A|C': 4 }) };
    for (const other of [same, close]) {
      const plan = planTrip(request({ mustVisit: ['A', other.id] }), car, [a, other], t);
      expect(legs(plan)[0]).toMatchObject({ minutes: 1, mode: 'walk', source: 'estimate' });
    }
    // Even when the walk limit is zero, such a pair is not driven.
    const strict = planTrip(request({ mustVisit: ['A', 'C'] }), prefs({ hasCar: true, maxWalkMin: 0 }), [a, close], t);
    expect(legs(strict)[0]).toMatchObject({ minutes: 1, mode: 'walk' });
  });

  it('ignores the table without a car', () => {
    const plan = planTrip(req, prefs({ maxWalkMin: 10 }), [a, b], { travelTable: table({ 'A|B': 17 }) });
    expect(legs(plan)).toEqual([{ ...estimateTravel(a, b)!, overLimit: true }]);
  });

  it('never invents a leg for a place without coordinates, even if the table has the pair', () => {
    const lost = place('L', 'sight', 0, 0, { lat: null, lng: null });
    const plan = planTrip(request({ mustVisit: ['A', 'L'] }), car, [a, lost], {
      travelTable: table({ 'A|L': 12 }),
    });
    expect(legs(plan)).toEqual([]);
  });

  it('orders the day by table minutes', () => {
    // On a line A–B–C the estimate visits B in the middle. The table makes A–C the quick pair.
    const c = place('C', 'sight', 0.04, 0);
    const three = request({ mustVisit: ['A', 'B', 'C'] });
    const plain = planTrip(three, car, [a, b, c]);
    expect(plain.days[0]!.items[1]!.placeId).toBe('B');
    const plan = planTrip(three, car, [a, b, c], {
      travelTable: table({ 'A|B': 50, 'B|C': 50, 'A|C': 6 }),
    });
    expect(plan.days[0]!.items[1]!.placeId).not.toBe('B');
    expect(plan.totals.driveMinutes).toBe(56);
    expect(plan.days[0]!.order.worstTravelMinutes).toBe(100);
  });

  it('applies the auto-pick distance cap with table minutes', () => {
    const stay = place('H', 'stay', 0, 0, { stayMinutes: null });
    const p = place('P', 'sight', 0.05, 0); // 21 minutes by estimate
    const q = place('Q', 'sight', 0.09, 0); // 33 minutes by estimate
    const two = request({ endDate: '2026-12-06', stayId: 'H' });
    expect(ids(planTrip(two, car, [stay, p, q]))).toEqual(expect.arrayContaining(['P']));
    expect(ids(planTrip(two, car, [stay, p, q]))).not.toContain('Q');
    const plan = planTrip(two, car, [stay, p, q], { travelTable: table({ 'H|P': 45, 'Q|H': 20 }) });
    expect(ids(plan)).toContain('Q');
    expect(ids(plan)).not.toContain('P');
  });

  it('says where driving times come from', () => {
    const named = planTrip(req, car, [a, b], {
      travelTable: { source: 'kakao-mobility', minutes: { 'A|B': 17 } },
    });
    expect(explainOrder(named, 0)).toContain('차로 17분');
    expect(explainOrder(named, 0)).toContain('운전 시간은 카카오 길찾기 값입니다.');
    const other = planTrip(req, car, [a, b], { travelTable: table({ 'A|B': 17 }) });
    expect(explainOrder(other, 0)).toContain('운전 시간은 test-table 값입니다.');
    // A day that mixes table legs and estimated car legs says how many are rough.
    const c = place('C', 'sight', 0.04, 0);
    const mixed = planTrip(request({ mustVisit: ['A', 'B', 'C'] }), car, [a, b, c], {
      travelTable: table({ 'A|B': 17 }),
    });
    expect(explainOrder(mixed, 0)).toContain('운전 시간은 test-table 값입니다. 차 구간 1개는 어림한 값입니다.');
    expect(explainOrder(other, 0)).not.toContain('어림한');
    // A day whose legs are all estimates keeps the old sentence.
    const none = planTrip(req, car, [a, b], { travelTable: table({}) });
    expect(explainOrder(none, 0)).toBe(explainOrder(planTrip(req, car, [a, b]), 0));
  });
});

describe('swapItem with a travel table', () => {
  const places = [
    place('A', 'sight', 0, 0),
    place('B', 'sight', 0.03, 0),
    place('M1', 'meal', 0.015, 0, { costPerPerson: 10000 }),
    place('M2', 'meal', 0.015, 0.02, { costPerPerson: 14000 }),
    place('M3', 'meal', 0.015, -0.02, { costPerPerson: 8000 }),
    place('M4', 'meal', 0.03, 0.02, { costPerPerson: 9000 }),
  ];
  const travelTable = table({
    'A|B': 21, 'A|M1': 13, 'M1|B': 12, 'A|M2': 31, 'M2|B': 7, 'M3|A': 9, 'B|M3': 26,
    'M1|M2': 11, 'M1|M3': 14, 'M2|M3': 19, // M4 pairs are missing on purpose
  });
  const req = request({ mustVisit: ['A', 'B'] });
  const ctx = { request: req, prefs: car, places, travelTable };
  const plan = planTrip(req, car, places, { travelTable });

  it('gives deltas that match the recalculated totals', () => {
    let swaps = 0;
    plan.days[0]!.items.forEach((item, i) => {
      for (const alt of item.alternatives) {
        const next = swapItem(plan, 0, i, alt.placeId, ctx);
        expect(next.totals.walkMinutes).toBe(plan.totals.walkMinutes + alt.delta.walkMinutes);
        expect(next.totals.driveMinutes).toBe(plan.totals.driveMinutes + alt.delta.driveMinutes);
        expect(next.totals.costPerPerson).toBe(plan.totals.costPerPerson + alt.delta.costPerPerson);
        expect(next.totals.estimatedLegs).toBe(legs(next).filter((l) => l.source === 'estimate').length);
        // Every car leg of the new plan follows the table when the pair is there.
        const day = next.days[0]!.items;
        day.forEach((it, k) => {
          const leg = it.legFromPrev;
          if (!leg || leg.mode !== 'car') return;
          const prev = day[k - 1]!.placeId;
          const m = travelTable.minutes[`${prev}|${it.placeId}`] ?? travelTable.minutes[`${it.placeId}|${prev}`];
          if (m === undefined) expect(leg.source).toBe('estimate');
          else expect([leg.minutes, leg.source]).toEqual([m, 'test-table']);
        });
        swaps++;
      }
    });
    expect(swaps).toBeGreaterThan(0);
    expect(plan.totals.estimatedLegs).toBe(legs(plan).filter((l) => l.source === 'estimate').length);
  });

  it('uses estimates again when the swap context has no table', () => {
    const i = plan.days[0]!.items.findIndex((x) => x.alternatives.length > 0);
    const alt = plan.days[0]!.items[i]!.alternatives[0]!;
    const next = swapItem(plan, 0, i, alt.placeId, { request: req, prefs: car, places });
    expect(legs(next).every((l) => l.source === 'estimate')).toBe(true);
  });
});
