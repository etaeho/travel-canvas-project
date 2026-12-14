import { describe, expect, it } from 'vitest';
import { planTrip, swapItem, type Plan } from '../src/index';
import { place, prefs, request } from './fixtures';

// 결정 D12: 꼭 갈 곳과 시간 정한 일정이 그날 쉬면 다른 날로 옮기기 전에 묻는다.
// 2026-12-05는 토요일(6), 12-06은 일요일(0)이다.

const allItems = (plan: Plan) => plan.days.flatMap((d) => d.items);
const dayOf = (plan: Plan, id: string) => plan.days.find((d) => d.items.some((i) => i.placeId === id))?.date;

const sights = [
  place('A', 'sight', 0.001, 0.002),
  place('B', 'sight', -0.003, 0.004),
  place('C', 'sight', 0.004, -0.001),
];
// 토요일에 쉬는 곳. A 바로 옆이라 A가 있는 토요일에 놓인다.
const satClosed = place('X', 'sight', 0.001, 0.0015, { closedDays: [6] });
const twoDays = {
  endDate: '2026-12-06',
  mustVisit: ['A', 'X'],
  fixed: [{ placeId: 'A', date: '2026-12-05', start: '10:00', end: '11:00' }],
};

describe('planTrip: 맞지 않는 곳은 묻는다(D12)', () => {
  it('does not move a closed must-visit to another day on its own', () => {
    const plan = planTrip(request(twoDays), prefs(), [satClosed, ...sights]);
    expect(dayOf(plan, 'X')).toBe('2026-12-05');
    expect(allItems(plan).find((i) => i.placeId === 'X')!.status).toBe('closed');
    expect(plan.conflicts).toEqual([
      {
        placeId: 'X',
        name: '테스트 장소 X',
        date: '2026-12-05',
        reason: 'closed',
        fixed: false,
        candidates: ['2026-12-06'],
      },
    ]);
  });

  it('moves it to the day the user chose', () => {
    const plan = planTrip(
      request({ ...twoDays, pinned: [{ placeId: 'X', date: '2026-12-06' }] }),
      prefs(),
      [satClosed, ...sights],
    );
    expect(dayOf(plan, 'X')).toBe('2026-12-06');
    expect(allItems(plan).find((i) => i.placeId === 'X')!.status).toBe('ok');
    expect(plan.conflicts).toEqual([]);
  });

  it('keeps it with a warning when the user chose to keep that day', () => {
    const plan = planTrip(
      request({ ...twoDays, pinned: [{ placeId: 'X', date: '2026-12-05' }] }),
      prefs(),
      [satClosed, ...sights],
    );
    expect(dayOf(plan, 'X')).toBe('2026-12-05');
    expect(plan.conflicts).toEqual([]);
    expect(plan.warnings).toContain('테스트 장소 X: 12월 5일(토)은 쉬는 날입니다. 꼭 갈 곳이라 일정에 남겼습니다.');
  });

  it('ignores a chosen day outside the trip and asks again', () => {
    const plan = planTrip(
      request({ ...twoDays, pinned: [{ placeId: 'X', date: '2026-12-09' }] }),
      prefs(),
      [satClosed, ...sights],
    );
    expect(dayOf(plan, 'X')).toBe('2026-12-05');
    expect(plan.conflicts.map((c) => c.placeId)).toEqual(['X']);
  });

  it('asks with no candidate day when the place opens on no day of the trip', () => {
    const plan = planTrip(request({ mustVisit: ['X'] }), prefs(), [satClosed, ...sights]);
    expect(dayOf(plan, 'X')).toBe('2026-12-05');
    expect(plan.conflicts).toEqual([expect.objectContaining({ placeId: 'X', candidates: [] })]);
  });

  it('asks about a fixed item on a closed day and keeps its time when moved', () => {
    const fixed = [{ placeId: 'X', date: '2026-12-05', start: '14:00', end: '15:00' }];
    const asked = planTrip(request({ endDate: '2026-12-06', mustVisit: ['X'], fixed }), prefs(), [
      satClosed,
      ...sights,
    ]);
    expect(dayOf(asked, 'X')).toBe('2026-12-05');
    expect(asked.conflicts).toEqual([
      expect.objectContaining({ placeId: 'X', date: '2026-12-05', fixed: true, candidates: ['2026-12-06'] }),
    ]);

    const moved = planTrip(
      request({ endDate: '2026-12-06', mustVisit: ['X'], fixed, pinned: [{ placeId: 'X', date: '2026-12-06' }] }),
      prefs(),
      [satClosed, ...sights],
    );
    const item = allItems(moved).find((i) => i.placeId === 'X')!;
    expect(dayOf(moved, 'X')).toBe('2026-12-06');
    expect(item).toMatchObject({ fixed: true, start: '14:00', end: '15:00', status: 'ok' });
    expect(moved.conflicts).toEqual([]);
  });

  it('asks about a closed must-visit meal instead of moving it', () => {
    const meal = place('M', 'meal', 0.001, 0.001, { closedDays: [6] });
    const plan = planTrip(request({ endDate: '2026-12-06', mustVisit: ['M'] }), prefs(), [
      meal,
      place('M2', 'meal', 0, 0),
      ...sights,
    ]);
    expect(dayOf(plan, 'M')).toBe('2026-12-05');
    expect(plan.conflicts).toEqual([
      expect.objectContaining({ placeId: 'M', date: '2026-12-05', candidates: ['2026-12-06'] }),
    ]);
    const moved = planTrip(
      request({ endDate: '2026-12-06', mustVisit: ['M'], pinned: [{ placeId: 'M', date: '2026-12-06' }] }),
      prefs(),
      [meal, place('M2', 'meal', 0, 0), ...sights],
    );
    expect(dayOf(moved, 'M')).toBe('2026-12-06');
    expect(moved.conflicts).toEqual([]);
  });

  it('drops nothing: every must-visit stays in the plan', () => {
    for (const pinned of [undefined, [{ placeId: 'X', date: '2026-12-06' }]]) {
      const plan = planTrip(request({ ...twoDays, ...(pinned ? { pinned } : {}) }), prefs(), [satClosed, ...sights]);
      for (const id of twoDays.mustVisit) expect(allItems(plan).some((i) => i.placeId === id), id).toBe(true);
    }
  });

  it('has no conflicts when everything fits, and a swap keeps the list', () => {
    const fine = planTrip(request({ endDate: '2026-12-06', mustVisit: ['A'] }), prefs(), sights);
    expect(fine.conflicts).toEqual([]);

    const more = Array.from({ length: 12 }, (_, k) => place(`S${k}`, 'sight', 0.0005 * k, -0.0005 * k));
    const ctx = { request: request(twoDays), prefs: prefs(), places: [satClosed, ...sights, ...more] };
    const plan = planTrip(ctx.request, ctx.prefs, ctx.places);
    expect(plan.conflicts).toHaveLength(1);
    const d = plan.days.findIndex((day) => day.items.some((i) => i.alternatives.length > 0));
    expect(d).toBeGreaterThanOrEqual(0);
    const i = plan.days[d]!.items.findIndex((item) => item.alternatives.length > 0);
    const next = swapItem(plan, d, i, plan.days[d]!.items[i]!.alternatives[0]!.placeId, ctx);
    expect(next.conflicts).toEqual(plan.conflicts);
  });
});
