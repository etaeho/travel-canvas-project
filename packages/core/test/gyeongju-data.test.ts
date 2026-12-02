// Runs the planner on the data team's file. Asserts only what stays true when the data is edited.
import { describe, expect, it } from 'vitest';
import raw from '../../../data/gyeongju/places.json';
import trip from '../../../data/gyeongju/trip-2026-12-05.json';
import matrix from '../../../data/gyeongju/drive-matrix.json';
import {
  explainOrder,
  planTrip,
  type Place,
  type Plan,
  type Prefs,
  type TravelTable,
  type TripRequest,
} from '../src/index';

const places = raw as unknown as Place[];
declare const console: { log(...args: unknown[]): void };

const req: TripRequest = {
  city: '경주',
  startDate: '2026-12-05',
  endDate: '2026-12-06',
  party: { count: 5, withElder: true },
  budgetPerPerson: null,
  stayId: null,
  mustVisit: ['gj-bulguksa', 'gj-daereungwon', 'gj-donggung-wolji'],
  fixed: [],
};
const prefs: Prefs = { maxWalkMin: 10, maxWaitMin: null, hasCar: true, likes: [], mood: [] };

/** Set PRINT_PLAN=1 to read the plan: PRINT_PLAN=1 npm test */
function print(plan: Plan): string {
  const lines: string[] = [];
  plan.days.forEach((day, d) => {
    lines.push(`■ ${day.date}`);
    for (const i of day.items) {
      const leg = i.legFromPrev
        ? `${i.legFromPrev.mode === 'car' ? '차' : '걸어서'} ${i.legFromPrev.minutes}분 (${i.legFromPrev.source})`
        : '-';
      const marks = [i.mine ? '꼭 갈 곳' : '', i.fixed ? '시간 고정' : '', i.status !== 'ok' ? i.status : '']
        .filter(Boolean)
        .join(', ');
      lines.push(`  ${i.start}~${i.end}  ${i.name}  [${i.category}]  이동: ${leg}${marks ? `  (${marks})` : ''}`);
      for (const a of i.alternatives) lines.push(`      대안: ${a.name} — ${a.reason}`);
    }
    lines.push(`  ${explainOrder(plan, d)}`);
  });
  lines.push(`합계: 걸어서 ${plan.totals.walkMinutes}분, 차로 ${plan.totals.driveMinutes}분, 한 사람 ${plan.totals.costPerPerson}원, 어림한 구간 ${plan.totals.estimatedLegs}개`);
  for (const w of plan.warnings) lines.push(`경고: ${w}`);
  return lines.join('\n');
}

describe('data/gyeongju/places.json', () => {
  const plan = planTrip(req, prefs, places);
  const items = plan.days.flatMap((d) => d.items);
  const byId = new Map(places.map((p) => [p.id, p]));

  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  if (env?.PRINT_PLAN) console.log(print(plan));

  it('produces a plan for both days', () => {
    expect(plan.days.map((d) => d.date)).toEqual(['2026-12-05', '2026-12-06']);
    expect(items.length).toBeGreaterThanOrEqual(req.mustVisit.length);
    plan.days.forEach((_, d) => expect(explainOrder(plan, d)).toMatch(/분/));
  });

  it('keeps every must-visit', () => {
    for (const id of req.mustVisit) {
      const found = items.filter((i) => i.placeId === id);
      expect(found, id).toHaveLength(1);
      expect(found[0]!.mine).toBe(true);
    }
  });

  it('auto-picks nothing tagged 어르신주의', () => {
    const picked = items.filter((i) => !i.mine && !i.fixed);
    for (const i of picked) expect(byId.get(i.placeId)!.tags, i.name).not.toContain('어르신주의');
    for (const a of items.flatMap((i) => i.alternatives)) {
      expect(byId.get(a.placeId)!.tags, a.name).not.toContain('어르신주의');
    }
  });

  it('warns about missing coordinates while any place lacks them', () => {
    const missing = places.some((p) => p.lat === null || p.lng === null);
    expect(plan.warnings.some((w) => w.includes('좌표'))).toBe(missing);
  });

  it('never flags a leg as over the limit when the party has a car', () => {
    expect(items.every((i) => !i.legFromPrev?.overLimit)).toBe(true);
  });
});

describe('data/gyeongju/trip-2026-12-05.json', () => {
  const tripReq = trip.request as unknown as TripRequest;
  const tripPrefs = trip.prefs as unknown as Prefs;
  const plan = planTrip(tripReq, tripPrefs, places);
  const byId = new Map(places.map((p) => [p.id, p]));
  const firstDay = plan.days[0]!;

  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  if (env?.PRINT_PLAN) console.log(`${trip.title}\n${print(plan)}`);

  it('keeps each fixed item at its exact time', () => {
    expect(tripReq.fixed.length).toBeGreaterThan(0);
    for (const f of tripReq.fixed) {
      const day = plan.days.find((d) => d.date === f.date)!;
      const item = day.items.find((i) => i.placeId === f.placeId);
      expect(item, f.placeId).toBeDefined();
      expect([item!.start, item!.end, item!.fixed]).toEqual([f.start, f.end, true]);
    }
  });

  it('starts nothing on the first day before the arrival time', () => {
    const arriveAt = tripReq.arriveAt ?? '09:30';
    expect(firstDay.date).toBe(tripReq.startDate);
    for (const i of firstDay.items) expect(i.start >= arriveAt, `${i.name} ${i.start}`).toBe(true);
  });

  it('auto-picks nothing tagged 어르신주의', () => {
    const picked = plan.days.flatMap((d) => d.items).filter((i) => !i.mine && !i.fixed);
    for (const i of picked) expect(byId.get(i.placeId)!.tags, i.name).not.toContain('어르신주의');
  });

  it('gives a leg only where both ends have coordinates', () => {
    for (const day of plan.days) {
      day.items.forEach((item, i) => {
        if (i === 0) return;
        const a = byId.get(day.items[i - 1]!.placeId)!;
        const b = byId.get(item.placeId)!;
        const known = a.lat !== null && a.lng !== null && b.lat !== null && b.lng !== null;
        expect(item.legFromPrev !== null, `${a.name} → ${b.name}`).toBe(known);
      });
    }
  });
});

describe('data/gyeongju/drive-matrix.json', () => {
  const travelTable = matrix as unknown as TravelTable;
  const tripReq = trip.request as unknown as TripRequest;
  const tripPrefs = trip.prefs as unknown as Prefs;
  const plan = planTrip(tripReq, tripPrefs, places, { travelTable });
  const pairs = plan.days.flatMap((d) =>
    d.items.flatMap((item, i) =>
      i > 0 && item.legFromPrev ? [{ from: d.items[i - 1]!, to: item, leg: item.legFromPrev }] : [],
    ),
  );
  const inMatrix = (a: string, b: string): number | undefined =>
    travelTable.minutes[`${a}|${b}`] ?? travelTable.minutes[`${b}|${a}`];

  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  if (env?.PRINT_PLAN) console.log(`${trip.title} (운전 시간표 사용)\n${print(plan)}`);

  it('uses the matrix for every car leg whose pair is in it', () => {
    for (const { from, to, leg } of pairs) {
      if (leg.mode !== 'car') continue;
      const minutes = inMatrix(from.placeId, to.placeId);
      const label = `${from.name} → ${to.name}`;
      if (minutes === undefined) {
        expect(leg.source, label).toBe('estimate');
      } else {
        expect(leg.source, label).toBe(travelTable.source);
        expect(leg.minutes, label).toBe(minutes);
      }
    }
  });

  it('estimates every walking leg and counts the estimated legs', () => {
    for (const { leg } of pairs) if (leg.mode === 'walk') expect(leg.source).toBe('estimate');
    expect(plan.totals.estimatedLegs).toBe(pairs.filter((p) => p.leg.source === 'estimate').length);
    expect(pairs.every((p) => !p.leg.overLimit)).toBe(true);
  });

  it('keeps the fixed items and the arrival time with the table', () => {
    for (const f of tripReq.fixed) {
      const item = plan.days.find((d) => d.date === f.date)!.items.find((i) => i.placeId === f.placeId);
      expect([item?.start, item?.end, item?.fixed]).toEqual([f.start, f.end, true]);
    }
    const arriveAt = tripReq.arriveAt ?? '09:30';
    for (const i of plan.days[0]!.items) expect(i.start >= arriveAt, i.name).toBe(true);
  });
});
