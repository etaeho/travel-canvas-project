// Cases from docs/research/usability-1. Real data files are used where the case was seen on them.
import { describe, expect, it } from 'vitest';
import raw from '../../../data/gyeongju/places.json';
import trip from '../../../data/gyeongju/trip-2026-12-05.json';
import matrix from '../../../data/gyeongju/drive-matrix.json';
import {
  DAY_END_DEFAULT,
  DAY_START_DEFAULT,
  costBreakdown,
  estimateTravel,
  explainOrder,
  planTrip,
  swapItem,
  type Place,
  type Plan,
  type PlanContext,
  type PlanItem,
  type Prefs,
  type TravelTable,
  type TripRequest,
} from '../src/index';
import { place, prefs, request } from './fixtures';

const realPlaces = raw as unknown as Place[];
const travelTable = matrix as unknown as TravelTable;
const realReq = trip.request as unknown as TripRequest;
const realPrefs = trip.prefs as unknown as Prefs;
const realById = new Map(realPlaces.map((p) => [p.id, p]));

const real = (r: Partial<TripRequest> = {}, p: Partial<Prefs> = {}) => {
  const ctx: PlanContext = {
    request: { ...realReq, ...r },
    prefs: { ...realPrefs, ...p },
    places: realPlaces,
    travelTable,
  };
  return { ctx, plan: planTrip(ctx.request, ctx.prefs, ctx.places, { travelTable }) };
};
/** The state the testers saw: no stay chosen, no leaving time. */
const bare = { stayId: null, leaveBy: undefined };

const items = (plan: Plan) => plan.days.flatMap((d) => d.items);
const visits = (day: { items: PlanItem[] }) => day.items.filter((i) => i.category !== 'stay');
const min = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
const gaps = (day: { items: PlanItem[] }) =>
  day.items.flatMap((item, i) => {
    if (i === 0) return [];
    const g = min(item.start) - min(day.items[i - 1]!.end) - (item.legFromPrev?.minutes ?? 0);
    return g >= 90 ? [g] : [];
  });
const NIGHT_SENTENCE = '야경이 좋은 곳은 저녁으로 옮겼습니다';

/** Many real-data plans, to check rules that must hold for every answer on the question screens. */
const variants: { name: string; ctx: PlanContext; plan: Plan }[] = [
  { name: '기본', ...real() },
  { name: '숙소 없음', ...real(bare) },
  { name: '어르신 없음', ...real({ party: { count: 5, withElder: false } }) },
  { name: '차 없음', ...real({}, { hasCar: false, maxWalkMin: 30 }) },
  { name: '차 없음, 숙소 없음', ...real(bare, { hasCar: false, maxWalkMin: 30 }) },
  { name: '불국사', ...real({ ...bare, mustVisit: ['gj-bulguksa'] }) },
  { name: '야경 셋', ...real({ ...bare, mustVisit: ['gj-donggung-wolji', 'gj-woljeonggyo', 'gj-cheomseongdae'] }) },
  { name: '2박 3일', ...real({ startDate: '2026-12-04', mustVisit: ['gj-bulguksa', 'gj-daereungwon'] }) },
  { name: '도착 10시', ...real({ ...bare, arriveAt: '10:00' }) },
];

describe('1b. must-visits share a day with their neighbours', () => {
  it('keeps 불국사 and 석굴암 on one day and far-apart places on different days', () => {
    for (const over of [{}, bare]) {
      const { plan } = real({ ...over, mustVisit: ['gj-bulguksa', 'gj-daereungwon', 'gj-seokguram'] });
      const dayOf = (id: string) => plan.days.findIndex((d) => d.items.some((i) => i.placeId === id));
      expect(dayOf('gj-bulguksa')).toBeGreaterThanOrEqual(0);
      expect(dayOf('gj-seokguram')).toBe(dayOf('gj-bulguksa'));
    }
    const a = place('A', 'sight', 0, 0);
    const b = place('B', 'sight', 0.001, 0);
    const far = place('F', 'sight', 0.2, 0);
    const plan = planTrip(request({ endDate: '2026-12-06', mustVisit: ['A', 'F', 'B'] }), prefs(), [a, b, far]);
    const dayOf = (id: string) => plan.days.findIndex((d) => d.items.some((i) => i.placeId === id));
    expect(dayOf('B')).toBe(dayOf('A'));
    expect(dayOf('F')).not.toBe(dayOf('A'));
  });
});

describe('1. one answer must not collapse the plan', () => {
  const base = real().plan;
  const baseBare = real(bare).plan;

  it('keeps days full whatever single like or mood is chosen', () => {
    const tags = ['유네스코', '사찰', '박물관', '고분', '한식', '한옥', '야경', '실내', '연못', '평지'];
    for (const tag of tags) {
      for (const [over, ref] of [[{}, base], [bare, baseBare]] as const) {
        for (const p of [{ likes: [tag] }, { mood: [tag] }]) {
          const plan = real(over, p).plan;
          plan.days.forEach((day, d) => {
            const want = Math.max(1, visits(ref.days[d]!).length - 1);
            expect(visits(day).length, `${tag} ${JSON.stringify(p)} ${day.date}`).toBeGreaterThanOrEqual(want);
          });
        }
      }
    }
  });

  it('ranks liked places first without dropping the rest (synthetic, as first reported)', () => {
    // A town centre, one liked place far outside it, and a fixed dinner without coordinates.
    const town = [
      ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => place(`S${n}`, 'sight', (n % 3) * 0.002, (n % 4) * 0.002)),
      ...[1, 2, 3, 4].map((n) => place(`M${n}`, 'meal', 0.001 * n, 0.001)),
      place('OUT', 'sight', 0.15, 0.1, { tags: ['유네스코'] }),
      place('LIKED', 'sight', 0.003, 0.003, { tags: ['유네스코'] }),
      place('D', 'meal', 0, 0, { lat: null, lng: null }),
    ];
    const req = request({
      endDate: '2026-12-06',
      fixed: [{ placeId: 'D', date: '2026-12-05', start: '18:00', end: '19:30' }],
    });
    const car = prefs({ hasCar: true, maxWalkMin: 10 });
    const plain = planTrip(req, car, town);
    const liked = planTrip(req, { ...car, likes: ['유네스코'] }, town);
    for (const plan of [plain, liked]) {
      for (const day of plan.days) expect(visits(day).length).toBeGreaterThanOrEqual(5);
    }
    expect(items(liked).some((i) => i.placeId === 'LIKED')).toBe(true);
    // The far place is beyond the distance cap. It must not drag the rest of the trip with it.
    expect(items(liked).some((i) => i.placeId === 'OUT')).toBe(false);
    // As a must-visit it goes in, and its day still has the town around it.
    const must = planTrip({ ...req, mustVisit: ['OUT'] }, car, town);
    const day = must.days.find((d) => d.items.some((i) => i.placeId === 'OUT'))!;
    expect(visits(day).length).toBeGreaterThanOrEqual(4);
    for (const d of must.days) expect(visits(d).length).toBeGreaterThanOrEqual(3);
  });

  it('keeps the day full when 불국사 is a must-visit', () => {
    for (const over of [{}, bare]) {
      const plan = real({ ...over, mustVisit: ['gj-bulguksa'] }).plan;
      const ref = real(over).plan;
      expect(items(plan).some((i) => i.placeId === 'gj-bulguksa')).toBe(true);
      expect(visits({ items: items(plan) }).length).toBeGreaterThanOrEqual(visits({ items: items(ref) }).length);
      for (const day of plan.days) expect(visits(day).length).toBeGreaterThanOrEqual(2);
    }
  });

  it('does not shrink the plan when no elder comes', () => {
    for (const [over, ref] of [[{}, base], [bare, baseBare]] as const) {
      const plan = real({ ...over, party: { count: 5, withElder: false } }).plan;
      expect(visits({ items: items(plan) }).length).toBeGreaterThanOrEqual(visits({ items: items(ref) }).length);
    }
  });

  it('fills every day of a three-day trip', () => {
    for (const startDate of ['2026-12-04']) {
      const plan = real({ startDate, mustVisit: ['gj-bulguksa', 'gj-daereungwon', 'gj-donggung-wolji', 'gj-cheomseongdae'] }).plan;
      expect(plan.days).toHaveLength(3);
      for (const day of plan.days) expect(visits(day).length, day.date).toBeGreaterThanOrEqual(3);
    }
    const later = real({ ...bare, endDate: '2026-12-07' }).plan;
    expect(later.days).toHaveLength(3);
    for (const day of later.days) expect(visits(day).length, day.date).toBeGreaterThanOrEqual(2);
  });

  it('spreads the planner\'s picks over the days instead of spending them on the first', () => {
    const few = [1, 2, 3, 4, 5, 6].map((n) => place(`S${n}`, 'sight', 0.001 * n, 0));
    const plan = planTrip(request({ endDate: '2026-12-07' }), prefs(), few);
    expect(plan.days.map((d) => d.items.length)).toEqual([2, 2, 2]);
  });
});

describe('2. the night-view sentence is only said when it is true', () => {
  const late = [{ days: [0, 1, 2, 3, 4, 5, 6], open: '09:00', close: '22:00' }];
  const early = [{ days: [0, 1, 2, 3, 4, 5, 6], open: '09:00', close: '17:00' }];
  const line = (n2Hours: typeof late) => [
    place('A', 'sight', 0, 0),
    place('N1', 'sight', 0.002, 0, { tags: ['야경'], hours: late }),
    place('B', 'sight', 0.004, 0),
    place('N2', 'sight', 0.006, 0, { tags: ['야경'], hours: n2Hours }),
    place('C', 'sight', 0.008, 0),
  ];
  const req = request({ mustVisit: ['A', 'N1', 'B', 'N2', 'C'] });

  it('says it when every night-view place of the day is in the evening', () => {
    const plan = planTrip(req, prefs(), line(late));
    for (const id of ['N1', 'N2']) expect(items(plan).find((i) => i.placeId === id)!.start >= '17:00').toBe(true);
    expect(plan.days[0]!.order.nightDaytime).toEqual([]);
    expect(explainOrder(plan, 0)).toContain(NIGHT_SENTENCE);
  });

  it('does not say it when one stayed in the daytime, and warns why', () => {
    const plan = planTrip(req, prefs(), line(early));
    expect(items(plan).find((i) => i.placeId === 'N1')!.start >= '17:00').toBe(true);
    const n2 = items(plan).find((i) => i.placeId === 'N2')!;
    expect(n2.start < '17:00').toBe(true);
    expect(plan.days[0]!.order.nightDaytime).toEqual(['N2']);
    expect(explainOrder(plan, 0)).not.toContain('야경');
    expect(plan.warnings).toContain(
      `테스트 장소 N2: 야경이 좋은 곳이지만 ${n2.start}에 넣었습니다. 저녁에는 문을 열지 않습니다.`,
    );
    expect(plan.warnings.some((w) => w.startsWith('테스트 장소 N1: 야경'))).toBe(false);
  });

  it('names leaving time and clashes as causes', () => {
    const leave = planTrip({ ...req, leaveBy: '16:00' }, prefs(), line(late));
    expect(leave.warnings.filter((w) => w.includes('떠나는 시각(16:00) 전에 저녁 방문이 끝나지 않습니다.'))).toHaveLength(2);
    const places = [...line(late), place('M', 'meal', 0.004, 0.001)];
    const clash = planTrip(
      { ...req, fixed: [{ placeId: 'M', date: '2026-12-05', start: '16:50', end: '20:20' }] },
      prefs(),
      places,
    );
    expect(clash.warnings.filter((w) => w.includes('저녁에 넣으면 다른 일정과 맞지 않습니다.'))).toHaveLength(2);
    expect(explainOrder(clash, 0)).not.toContain('야경');
  });

  it('holds on the real data for every variant, also after a swap', () => {
    const check = (plan: Plan, label: string) =>
      plan.days.forEach((day, d) => {
        const night = day.items.filter(
          (i) => !i.fixed && i.category !== 'meal' && realById.get(i.placeId)!.tags.includes('야경'),
        );
        const daytime = night.filter((i) => i.start < '17:00');
        expect(day.order.nightDaytime, label).toEqual(daytime.map((i) => i.placeId));
        if (explainOrder(plan, d).includes(NIGHT_SENTENCE)) expect(daytime, label).toEqual([]);
        for (const i of daytime) {
          expect(plan.warnings.some((w) => w.startsWith(`${i.name}: 야경이 좋은 곳이지만 ${i.start}에 넣었습니다.`)), `${label} ${i.name}`).toBe(true);
        }
      });
    for (const v of variants) {
      check(v.plan, v.name);
      v.plan.days.forEach((day, d) =>
        day.items.forEach((item, i) => {
          for (const alt of item.alternatives) check(swapItem(v.plan, d, i, alt.placeId, v.ctx), `${v.name} swap`);
        }),
      );
    }
  });
});

describe('3. gaps are filled or explained', () => {
  const hour = { stayMinutes: 60 };
  const town = [
    place('A', 'sight', 0, 0, hour),
    ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => place(`S${n}`, 'sight', 0.001 * n, 0.001, hour)),
    place('M1', 'meal', 0.001, 0),
    place('M2', 'meal', 0.002, 0),
  ];
  const req = request({
    mustVisit: ['A'],
    fixed: [{ placeId: 'M2', date: '2026-12-05', start: '18:30', end: '19:30' }],
  });

  it('fills a gap with open places before leaving it', () => {
    const plan = planTrip(req, prefs(), town);
    expect(gaps(plan.days[0]!)).toEqual([]);
    expect(plan.warnings.filter((w) => w.includes('빕니다'))).toEqual([]);
  });

  it('with an elder keeps the calmer day and says so', () => {
    const plan = planTrip({ ...req, party: { count: 3, withElder: true } }, prefs(), town);
    const day = plan.days[0]!;
    expect(day.items.filter((i) => i.category !== 'meal')).toHaveLength(4);
    const found = gaps(day);
    expect(found).toHaveLength(1);
    const lines = plan.warnings.filter((w) => w.includes('빕니다'));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^12월 5일\(토\) \d\d:\d\d~\d\d:\d\d: /);
    expect(lines[0]).toContain(`${found[0]}분이 빕니다. 어르신과 함께라 하루 4곳까지만 넣었습니다.`);
  });

  it('says so when a gap waits for a night view', () => {
    const night = place('N', 'sight', 0.001, 0, {
      tags: ['야경'],
      hours: [{ days: [6], open: '09:00', close: '22:00' }],
    });
    const plan = planTrip(request({ mustVisit: ['A', 'N'] }), prefs(), [town[0]!, night]);
    const line = plan.warnings.find((w) => w.includes('빕니다'))!;
    expect(line).toContain('야경이 좋은 테스트 장소 N에 맞춰 저녁까지 기다립니다.');
  });

  it('names what is missing when nothing can fill the gap', () => {
    const lunch = place('M1', 'meal', 0.001, 0);
    const fixedAt = { fixed: [{ placeId: 'M1', date: '2026-12-05', start: '15:00', end: '16:00' }] };
    const none = planTrip(request({ mustVisit: ['A'], ...fixedAt }), prefs(), [town[0]!, lunch]);
    expect(none.warnings.find((w) => w.includes('빕니다'))).toContain('넣을 곳이 남아 있지 않습니다.');

    const shut = place('X', 'sight', 0.001, 0.001, { hours: [{ days: [6], open: '17:00', close: '20:00' }] });
    const closed = planTrip(request({ mustVisit: ['A'], ...fixedAt, leaveBy: '16:30' }), prefs(), [town[0]!, lunch, shut]);
    expect(closed.warnings.find((w) => w.includes('빕니다'))).toContain('그 시간에 문 여는 곳이 남아 있지 않습니다.');

    const far = place('F', 'sight', 0.2, 0.2);
    const capped = planTrip(request({ mustVisit: ['A'], ...fixedAt }), prefs({ hasCar: true }), [town[0]!, lunch, far, place('G', 'sight', 0.2, 0.201)]);
    expect(capped.warnings.find((w) => w.includes('빕니다'))).toContain('차로 30분 안에 갈 곳이 남아 있지 않습니다.');
  });

  it('explains every gap of 90 minutes or more on the real data', () => {
    for (const v of variants) {
      v.plan.days.forEach((day) => {
        const lines = v.plan.warnings.filter((w) => w.startsWith(`${day.date.slice(5, 7).replace(/^0/, '')}월 ${Number(day.date.slice(8))}일`) && w.includes('빕니다'));
        expect(lines.length, `${v.name} ${day.date}`).toBe(gaps(day).length);
      });
    }
  });
});

describe('4. alternatives respect the limits', () => {
  it('offers nothing beyond the walk limit when there is no car', () => {
    const ps = [
      place('A', 'sight', 0, 0),
      place('B', 'sight', 0.002, 0),
      place('C', 'sight', 0.004, 0),
      place('N1', 'sight', 0.003, 0.001),
      place('N2', 'sight', 0.001, 0.001),
      place('N3', 'sight', 0.002, 0.001),
      place('FAR', 'sight', 0.009, 0), // 18 minutes from A: inside the pick cap, over the walk limit
    ];
    const req = request({ party: { count: 3, withElder: true }, mustVisit: ['A', 'C'] });
    const altIds = (p: Plan) => items(p).flatMap((i) => i.alternatives.map((a) => a.placeId));
    const plan = planTrip(req, prefs({ maxWalkMin: 10 }), ps);
    expect(items(plan).map((i) => i.placeId)).not.toContain('FAR');
    expect(altIds(plan).length).toBeGreaterThan(0);
    expect(altIds(plan)).not.toContain('FAR');
    expect(altIds(planTrip(req, prefs({ maxWalkMin: null }), ps))).toContain('FAR');
  });

  it('holds on the real data: walk limit, distance cap, closed-down and elder tags', () => {
    for (const v of variants) {
      const { prefs: p, request: r } = v.ctx;
      for (const day of v.plan.days) {
        day.items.forEach((item, i) => {
          const place = realById.get(item.placeId)!;
          if (!item.mine && !item.fixed) {
            expect(place.tags, `${v.name} ${item.name}`).not.toContain('폐업 표시');
            if (r.party.withElder) expect(place.tags).not.toContain('어르신주의');
          }
          for (const alt of item.alternatives) {
            const ap = realById.get(alt.placeId)!;
            expect(ap.tags, `${v.name} ${alt.name}`).not.toContain('폐업 표시');
            if (r.party.withElder) expect(ap.tags).not.toContain('어르신주의');
            const next = swapItem(v.plan, day === v.plan.days[0] ? 0 : v.plan.days.indexOf(day), i, alt.placeId, v.ctx);
            const swapped = next.days[v.plan.days.indexOf(day)]!.items;
            for (const leg of [swapped[i]!.legFromPrev, swapped[i + 1]?.legFromPrev]) {
              if (!leg) continue;
              if (!p.hasCar && p.maxWalkMin !== null) expect(leg.minutes, `${v.name} ${alt.name}`).toBeLessThanOrEqual(p.maxWalkMin);
              if (p.hasCar && leg.mode === 'car') expect(leg.minutes, `${v.name} ${alt.name}`).toBeLessThanOrEqual(60);
            }
          }
        });
      }
    }
  });

  it('applies the auto-pick distance cap to alternatives', () => {
    const stay = place('H', 'stay', 0, 0, { stayMinutes: null });
    const ps = [stay, place('A', 'sight', 0.002, 0), place('B', 'sight', 0.003, 0), place('F', 'sight', 0.09, 0)];
    const plan = planTrip(request({ endDate: '2026-12-06', stayId: 'H' }), prefs({ hasCar: true }), ps);
    const alts = items(plan).flatMap((i) => i.alternatives.map((a) => a.placeId));
    expect(alts).not.toContain('F');
    expect(items(plan).map((i) => i.placeId)).not.toContain('F');
  });

  it('never leaves one of its own picks outside opening hours or past the end of the day', () => {
    for (const v of variants) {
      const { end } = { end: v.ctx.request.leaveBy };
      v.plan.days.forEach((day, d) => {
        const last = d === v.plan.days.length - 1;
        for (const item of day.items) {
          if (item.mine || item.fixed) continue;
          expect(['ok', 'unverified'], `${v.name} ${item.name} ${item.start}`).toContain(item.status);
          expect(item.end <= (last && end ? end : DAY_END_DEFAULT), `${v.name} ${item.name} ${item.end}`).toBe(true);
        }
      });
    }
  });

  it('never picks or offers a place tagged 폐업 표시, and warns when the user picked one', () => {
    const gone = place('X', 'sight', 0.001, 0, { tags: ['폐업 표시'] });
    const ps = [place('A', 'sight', 0, 0), place('B', 'sight', 0.002, 0), gone];
    const plan = planTrip(request({ mustVisit: ['A'] }), prefs(), ps);
    expect(items(plan).map((i) => i.placeId)).not.toContain('X');
    expect(items(plan).flatMap((i) => i.alternatives.map((a) => a.placeId))).not.toContain('X');
    const mine = planTrip(request({ mustVisit: ['X'] }), prefs(), ps);
    expect(items(mine).some((i) => i.placeId === 'X')).toBe(true);
    expect(mine.warnings).toContain('테스트 장소 X: 문을 닫았다는 표시가 있습니다. 가기 전에 확인해 주세요.');
  });
});

describe('5. unknown is not "same"', () => {
  const elder = { count: 3, withElder: true };
  const sights = [1, 2, 3, 4, 5, 6, 7, 8].map((n) =>
    place(`S${n}`, 'sight', 0.001 * n, 0, { costPerPerson: n % 2 === 0 ? null : 1000 * n }),
  );
  const lost = place('L', 'sight', 0, 0, { lat: null, lng: null });

  it('marks travel as unknown next to a place without coordinates, and cost when a price is missing', () => {
    const ps = [lost, ...sights];
    const plan = planTrip(request({ party: elder, mustVisit: ['L'] }), prefs(), ps);
    const byId = new Map(ps.map((p) => [p.id, p]));
    const day = plan.days[0]!.items;
    let unknownTravel = 0;
    let unknownCost = 0;
    day.forEach((item, i) => {
      const besideLost = day[i - 1]?.placeId === 'L' || day[i + 1]?.placeId === 'L';
      for (const a of item.alternatives) {
        expect(a.delta.unknown.travel, a.placeId).toBe(besideLost);
        expect(a.reason.includes('이동 시간은 알 수 없습니다.')).toBe(besideLost);
        if (besideLost) expect(a.reason).not.toContain('줄어듭니다');
        const noPrice = byId.get(a.placeId)!.costPerPerson === null || byId.get(item.placeId)!.costPerPerson === null;
        expect(a.delta.unknown.cost, a.placeId).toBe(noPrice);
        expect(a.reason.includes('경비는 알 수 없습니다.')).toBe(noPrice);
        if (noPrice) expect(a.reason).not.toContain('덜 듭니다');
        unknownTravel += besideLost ? 1 : 0;
        unknownCost += noPrice ? 1 : 0;
      }
    });
    expect(unknownTravel).toBeGreaterThan(0);
    expect(unknownCost).toBeGreaterThan(0);
  });

  it('marks nothing as unknown when both can be computed', () => {
    const priced = sights.map((p, n) => ({ ...p, costPerPerson: 1000 * n }));
    const plan = planTrip(request({ party: elder }), prefs(), priced);
    const alts = items(plan).flatMap((i) => i.alternatives);
    expect(alts.length).toBeGreaterThan(0);
    for (const a of alts) {
      expect(a.delta.unknown).toEqual({ travel: false, cost: false });
      expect(a.reason).not.toContain('알 수 없습니다');
    }
  });

  it('carries the field on every alternative of the real data', () => {
    for (const v of variants) {
      for (const a of items(v.plan).flatMap((i) => i.alternatives)) {
        expect(typeof a.delta.unknown.travel).toBe('boolean');
        expect(a.delta.unknown.cost).toBe(a.reason.includes('경비는 알 수 없습니다.'));
        if (realById.get(a.placeId)!.costPerPerson === null) expect(a.delta.unknown.cost).toBe(true);
        expect(a.reason.includes('알 수 없습니다')).toBe(a.delta.unknown.travel || a.delta.unknown.cost);
      }
    }
  });
});

describe('6. after hours is not a closed day', () => {
  const sight = place('A', 'sight', 0, 0, { hours: [{ days: [0, 1, 2, 3, 4, 5, 6], open: '09:00', close: '17:00' }] });
  const at = (start: string, end: string) =>
    request({ fixed: [{ placeId: 'A', date: '2026-12-05', start, end }] });

  it('marks a visit outside the hours of an open day as afterHours', () => {
    const plan = planTrip(at('19:00', '20:00'), prefs(), [sight]);
    expect(items(plan)[0]!.status).toBe('afterHours');
    expect(plan.warnings).toContain(
      '테스트 장소 A: 12월 5일(토) 19:00~20:00에는 문을 열지 않습니다. 이날 여는 시간은 09:00~17:00입니다. 정한 시간이라 그대로 두었습니다.',
    );
    expect(plan.warnings.some((w) => w.includes('쉬는 날'))).toBe(false);
  });

  it('keeps closed for a day the place does not open', () => {
    const plan = planTrip(at('10:00', '11:00'), prefs(), [{ ...sight, closedDays: [6] }]);
    expect(items(plan)[0]!.status).toBe('closed');
    expect(plan.warnings).toContain('테스트 장소 A: 12월 5일(토)은 쉬는 날입니다. 정한 시간이라 그대로 두었습니다.');
    const noEntry = { ...sight, hours: [{ days: [1, 2, 3], open: '09:00', close: '17:00' }] };
    expect(items(planTrip(at('10:00', '11:00'), prefs(), [noEntry]))[0]!.status).toBe('closed');
  });

  it('is ok inside the hours', () => {
    expect(items(planTrip(at('10:00', '11:00'), prefs(), [sight]))[0]!.status).toBe('ok');
  });
});

describe('7. a fixed time outside the trip window is kept and named', () => {
  const dinner = realReq.fixed[0]!;

  it('before arrival', () => {
    const { plan, ctx } = real({ arriveAt: '16:30', fixed: [{ ...dinner, start: '12:00', end: '13:00' }] });
    const first = plan.days.find((d) => d.date === dinner.date)!;
    const item = first.items.find((i) => i.placeId === dinner.placeId)!;
    expect([item.start, item.end, item.fixed]).toEqual(['12:00', '13:00', true]);
    expect(plan.warnings).toContain(
      `${item.name}: 12:00에 시작하도록 정했는데 도착 시각은 16:30입니다. 정한 시간이라 그대로 두었습니다.`,
    );
    // Nothing else is moved before the arrival to keep it company.
    for (const i of first.items) if (!i.fixed) expect(i.start >= ctx.request.arriveAt!, i.name).toBe(true);
  });

  it('after the leaving time', () => {
    const { plan } = real({
      leaveBy: '15:30',
      fixed: [{ ...dinner, date: realReq.endDate, start: '15:00', end: '16:30' }],
    });
    const item = items(plan).find((i) => i.placeId === dinner.placeId)!;
    expect([item.start, item.end, item.fixed]).toEqual(['15:00', '16:30', true]);
    expect(plan.warnings).toContain(
      `${item.name}: 16:30에 끝나도록 정했는데 떠나는 시각은 15:30입니다. 정한 시간이라 그대로 두었습니다.`,
    );
  });

  it('says nothing when the fixed time is inside the window', () => {
    expect(real().plan.warnings.some((w) => w.includes('도착 시각') || w.includes('떠나는 시각은'))).toBe(false);
  });
});

describe('8. long walks without a car', () => {
  it('says once that public transport times are missing and names the legs', () => {
    // One day, two must-visits a long way apart: there is no way around a long walk.
    const { plan } = real(
      { ...bare, startDate: realReq.endDate, fixed: [], mustVisit: ['gj-bulguksa', 'gj-national-museum'] },
      { hasCar: false, maxWalkMin: 30 },
    );
    const lines = plan.warnings.filter((w) => w.startsWith('대중교통 시간은 아직 알 수 없습니다.'));
    expect(lines).toHaveLength(1);
    const long = items(plan).flatMap((i) => (i.legFromPrev && i.legFromPrev.minutes > 90 ? [i.legFromPrev] : []));
    expect(long.length).toBeGreaterThan(0);
    for (const leg of long) expect([leg.mode, leg.overLimit]).toEqual(['walk', true]);
    expect(lines[0]).toContain(`${long.length}곳`);
    for (const leg of long) expect(lines[0]).toContain(`걸어서 ${leg.minutes}분`);
  });

  it('uses 45 minutes when there is no walk limit, and stays quiet otherwise', () => {
    const a = place('A', 'sight', 0, 0);
    const b = place('B', 'sight', 0.03, 0); // about an hour on foot
    const req = request({ mustVisit: ['A', 'B'] });
    const walk = estimateTravel(a, b)!.minutes;
    expect(walk).toBeGreaterThan(45);
    expect(planTrip(req, prefs({ maxWalkMin: null }), [a, b]).warnings).toContain(
      `대중교통 시간은 아직 알 수 없습니다. 걸어가기에 먼 구간이 1곳 있습니다: 테스트 장소 A → 테스트 장소 B(걸어서 ${walk}분).`,
    );
    expect(planTrip(req, prefs({ maxWalkMin: 30 }), [a, b]).warnings.some((w) => w.startsWith('대중교통'))).toBe(false);
    expect(planTrip(req, prefs({ maxWalkMin: 10 }), [a, b]).warnings.some((w) => w.startsWith('대중교통'))).toBe(true);
    expect(planTrip(req, prefs({ hasCar: true, maxWalkMin: 10 }), [a, b]).warnings.some((w) => w.startsWith('대중교통'))).toBe(false);
    for (const v of variants) {
      if (v.ctx.prefs.hasCar) expect(v.plan.warnings.some((w) => w.startsWith('대중교통')), v.name).toBe(false);
    }
  });
});

describe('9. cost breakdown', () => {
  it('adds up to the plan total on the real data', () => {
    for (const v of variants) {
      const cost = costBreakdown(v.plan, v.ctx);
      expect(cost.total, v.name).toBe(v.plan.totals.costPerPerson);
      expect(Object.keys(cost.byCategory).sort()).toEqual(['activity', 'bar', 'cafe', 'meal', 'sight', 'stay']);
      expect(Object.values(cost.byCategory).reduce((s, n) => s + n, 0)).toBe(cost.total);
      expect(cost.totalForParty).toBe(cost.total * v.ctx.request.party.count);
      const unknown = [...new Set(items(v.plan).map((i) => i.placeId))].filter((id) => realById.get(id)!.costPerPerson === null);
      expect([...cost.unknownPlaceIds].sort()).toEqual(unknown.sort());
    }
  });

  it('counts a stay once per night and follows the head count', () => {
    const ps = [
      place('H', 'stay', 0, 0, { stayMinutes: null, costPerPerson: 50000 }),
      place('A', 'sight', 0.001, 0, { costPerPerson: 3000 }),
      place('M', 'meal', 0.002, 0, { costPerPerson: null }),
    ];
    const req = request({ endDate: '2026-12-07', stayId: 'H', mustVisit: ['A', 'M'], party: { count: 4, withElder: false } });
    const ctx = { request: req, prefs: prefs(), places: ps };
    const plan = planTrip(req, ctx.prefs, ps);
    const cost = costBreakdown(plan, ctx);
    expect(cost.byCategory).toEqual({ stay: 100000, meal: 0, cafe: 0, sight: 3000, activity: 0, bar: 0 });
    expect(cost.unknownPlaceIds).toEqual(['M']);
    expect(cost.total).toBe(103000);
    expect(cost.totalForParty).toBe(412000);
    const two = costBreakdown(plan, { ...ctx, request: { ...req, party: { count: 2, withElder: false } } });
    expect(two.totalForParty).toBe(206000);
  });
});

describe('10. day window defaults', () => {
  it('exports them', () => {
    expect([DAY_START_DEFAULT, DAY_END_DEFAULT]).toEqual(['09:30', '20:30']);
    const plan = planTrip(request({ mustVisit: ['A'] }), prefs(), [place('A', 'sight', 0, 0)]);
    expect(items(plan)[0]!.start).toBe(DAY_START_DEFAULT);
  });
});

describe('11. tone', () => {
  it('speaks politely in every warning, reason and explanation', () => {
    const texts: string[] = [];
    const collect = (plan: Plan) => {
      texts.push(...plan.warnings, ...items(plan).flatMap((i) => i.alternatives.map((a) => a.reason)));
      plan.days.forEach((_, d) => texts.push(explainOrder(plan, d)));
    };
    for (const v of variants) collect(v.plan);
    collect(real({ budgetPerPerson: 0, mustVisit: ['gj-seokguram', 'gj-hwangnam-maetdol-sundubu', 'nope'], arriveAt: '19:00' }).plan);
    collect(real({ fixed: [{ ...realReq.fixed[0]!, date: '2027-01-01' }] }, { hasCar: false, maxWalkMin: 5 }).plan);
    expect(texts.length).toBeGreaterThan(50);
    for (const text of texts) {
      // Quoted elderNote text is data, not our wording.
      const ours = text.replace(/"[^"]*"/g, '').trim();
      expect(ours, text).not.toMatch(/[^니]다\.(\s|$)/);
      expect(ours, text).toMatch(/(니다\.|세요\.|곳\.|\)\.|: \S+)$/);
    }
  });
});
