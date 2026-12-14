import {
  DEFAULT_DAY_END,
  DEFAULT_DAY_START,
  MEAL_WINDOWS,
  NIGHT_START,
  NIGHT_TAG,
  makeLegFn,
  nightPossible,
  searchOrders,
  stayOf,
  toItems,
  type DayCtx,
  type DayParts,
  type Entry,
  type LegFn,
  type MealSlot,
  type SearchResult,
} from './schedule';
import { chooseTravel, type Coords } from './travel';
import { dateLabel, datesBetween, openIntervals, toHHMM, toMin, weekdayOf, won } from './time';
import type {
  Alternative,
  Category,
  OrderStats,
  Place,
  Plan,
  PlanContext,
  PlanDay,
  PlanConflict,
  PlanItem,
  PlanOptions,
  Prefs,
  TravelEstimate,
  TripRequest,
} from './types';

const SLOTS: MealSlot[] = ['lunch', 'dinner'];
const SLOT_KO: Record<MealSlot, string> = { lunch: '점심', dinner: '저녁' };
/** non-meal stops per day, counting the user's own */
export const STOPS_PER_DAY = 5;
export const STOPS_PER_DAY_ELDER = 4;
/** Without an elder, up to this many more stops may be added, only to fill a long gap. */
const EXTRA_STOPS_FOR_GAPS = 2;
/** rough travel allowance per stop when checking that a day is not overfilled */
const BUFFER_PER_STOP_MIN = 20;
const MAX_ALTERNATIVES = 3;
/** how far an empty day counts as being from a must-visit, when choosing its day */
const EMPTY_DAY_DISTANCE_MIN = 15;
/** With a car, the planner never picks a place farther than this drive from every anchor of the day. */
export const AUTO_PICK_MAX_DRIVE_MIN = 30;
/** Without a car, the planner never picks a place farther than maxWalkMin times this on foot. */
export const AUTO_PICK_WALK_FACTOR = 2;
/** Free time of this many minutes or more between two items is filled or explained. */
export const GAP_WARNING_MIN = 90;
/** Without a car, a walk longer than maxWalkMin times this needs public transport. */
export const LONG_WALK_FACTOR = 3;
/** The same, when there is no walk limit. */
export const LONG_WALK_MIN = 45;
/** with an elder: never picked or offered by the planner */
export const ELDER_CAUTION_TAG = '어르신주의';
/** never picked or offered by the planner */
export const CLOSED_DOWN_TAG = '폐업 표시';
/** with an elder: picked first */
const ELDER_EASY_TAGS = ['평지', '실내'];
const CATEGORY_KO: Record<Category, string> = {
  stay: '숙소',
  meal: '식당',
  cafe: '카페',
  sight: '명소',
  activity: '체험',
  bar: '술집',
};
const CATEGORY_ORDER: Category[] = ['stay', 'meal', 'cafe', 'sight', 'activity', 'bar'];
const STOP_CATEGORIES: Category[] = ['sight', 'activity', 'cafe'];
const hasCoords = (p: Place): boolean => p.lat !== null && p.lng !== null;
const stopTarget = (request: TripRequest): number =>
  request.party.withElder ? STOPS_PER_DAY_ELDER : STOPS_PER_DAY;

interface DraftDay {
  date: string;
  weekday: number;
  start: number;
  end: number;
  fixed: Entry[];
  free: Entry[];
}

const entry = (place: Place, over: Partial<Entry>): Entry => ({
  place,
  kind: 'free',
  mine: false,
  slot: null,
  fixedStart: 0,
  fixedEnd: 0,
  auto: false,
  ...over,
});

function mealFits(place: Place, weekday: number, slot: MealSlot): boolean {
  const ivs = openIntervals(place, weekday);
  if (ivs === null) return true;
  const [from, to] = MEAL_WINDOWS[slot];
  return ivs.some(([o, c]) => Math.max(from, o) <= to && Math.max(from, o) + stayOf(place) <= c);
}

/** true when a visit fits inside [from, to] and inside the place's hours that day */
function fitsWindow(place: Place, weekday: number, from: number, to: number): boolean {
  const duration = stayOf(place);
  const ivs = openIntervals(place, weekday);
  if (ivs === null) return from + duration <= to;
  return ivs.some(([o, c]) => Math.max(from, o) + duration <= Math.min(to, c));
}

/** false when the party arrives after the meal window or leaves before it */
function slotUsable(day: DraftDay, slot: MealSlot): boolean {
  const [from, to] = MEAL_WINDOWS[slot];
  return to >= day.start && from + 30 <= day.end;
}

function slotTaken(day: DraftDay, slot: MealSlot): boolean {
  const [from, to] = MEAL_WINDOWS[slot];
  return (
    day.free.some((e) => e.slot === slot) ||
    day.fixed.some(
      (e) => e.place.category === 'meal' && e.fixedStart < to + 60 && e.fixedEnd > from,
    )
  );
}

const dayLoad = (day: DraftDay): number =>
  day.free.reduce((s, e) => s + stayOf(e.place) + BUFFER_PER_STOP_MIN, 0) +
  day.fixed.reduce((s, e) => s + (e.fixedEnd - e.fixedStart), 0);

/** The first day starts at arriveAt. The last day ends by leaveBy. */
export function dayLimits(
  request: TripRequest,
  dayIndex: number,
  dayCount: number,
): { start: number; end: number } {
  return {
    start: dayIndex === 0 && request.arriveAt ? toMin(request.arriveAt) : DEFAULT_DAY_START,
    end: dayIndex === dayCount - 1 && request.leaveBy ? toMin(request.leaveBy) : DEFAULT_DAY_END,
  };
}

export function dayCtxFor(
  date: string,
  leg: LegFn,
  ctx: PlanContext,
  dayIndex: number,
  dayCount: number,
): DayCtx {
  const { start, end } = dayLimits(ctx.request, dayIndex, dayCount);
  return {
    date,
    weekday: weekdayOf(date),
    leg,
    maxWalkMin: ctx.prefs.maxWalkMin,
    dayStart: start,
    dayEnd: end,
  };
}

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
};

/**
 * What the planner may pick or offer on its own, and how far it may reach.
 * Shared by auto-picks, alternatives and the gap explanations, so they cannot disagree.
 *
 * Reach is measured from fixed points that one far-out place cannot move: the stay, or without
 * a stay the middle of the place list, plus each of the user's own places that day.
 */
function makePolicy(ctx: PlanContext, leg: LegFn) {
  const { request, prefs, places } = ctx;
  const withElder = request.party.withElder;
  const stay = request.stayId ? places.find((p) => p.id === request.stayId) : undefined;
  const known = places.filter(hasCoords);
  const hub: Coords | null =
    known.length > 0
      ? { lat: median(known.map((p) => p.lat!)), lng: median(known.map((p) => p.lng!)) }
      : null;
  const base: Place | Coords | null = stay && hasCoords(stay) ? stay : hub;

  const travel = (anchor: Place | Coords, p: Place): TravelEstimate | null =>
    'id' in anchor
      ? leg(anchor, p)
      : chooseTravel(anchor, p, { withElder, hasCar: prefs.hasCar, maxWalkMin: prefs.maxWalkMin });
  const anchors = (own: Place[]): (Place | Coords)[] => [
    ...(base ? [base] : []),
    ...own.filter(hasCoords),
  ];
  const beyond = (l: TravelEstimate | null): boolean => {
    if (!l) return false;
    if (prefs.hasCar) return l.mode === 'car' && l.minutes > AUTO_PICK_MAX_DRIVE_MIN;
    return prefs.maxWalkMin !== null && l.minutes > prefs.maxWalkMin * AUTO_PICK_WALK_FACTOR;
  };

  return {
    /** tags that keep a place out of auto-picks and alternatives */
    excluded: (p: Place): boolean =>
      p.tags.includes(CLOSED_DOWN_TAG) || (withElder && p.tags.includes(ELDER_CAUTION_TAG)),
    /** true when the place is beyond the cap from every anchor of the day */
    tooFar: (p: Place, own: Place[]): boolean => {
      const from = anchors(own);
      return from.length > 0 && from.every((a) => beyond(travel(a, p)));
    },
    /** minutes to the nearest anchor, for ranking */
    near: (p: Place, own: Place[]): number => {
      const mins = anchors(own).map((a) => travel(a, p)?.minutes ?? 0);
      return mins.length > 0 ? Math.min(...mins) : 0;
    },
    capText: (): string =>
      prefs.hasCar
        ? `차로 ${AUTO_PICK_MAX_DRIVE_MIN}분 안에`
        : `걸어서 ${(prefs.maxWalkMin ?? 0) * AUTO_PICK_WALK_FACTOR}분 안에`,
  };
}

/** The user's own places on a finished day: must-visits and fixed items. */
const ownPlaces = (items: PlanItem[], byId: Map<string, Place>): Place[] =>
  items
    .filter((i) => (i.mine || i.fixed) && i.category !== 'stay')
    .flatMap((i) => byId.get(i.placeId) ?? []);

export interface Gap {
  /** index of the item after the gap */
  index: number;
  from: number;
  to: number;
  minutes: number;
}

/** Free time of GAP_WARNING_MIN or more between two items, after the travel between them. */
export function findGaps(items: PlanItem[]): Gap[] {
  const out: Gap[] = [];
  for (let i = 1; i < items.length; i++) {
    const from = toMin(items[i - 1]!.end) + (items[i]!.legFromPrev?.minutes ?? 0);
    const to = toMin(items[i]!.start);
    if (to - from >= GAP_WARNING_MIN) out.push({ index: i, from, to, minutes: to - from });
  }
  return out;
}

export function planTrip(
  request: TripRequest,
  prefs: Prefs,
  places: Place[],
  opts: PlanOptions = {},
): Plan {
  const ctx: PlanContext = { request, prefs, places, travelTable: opts.travelTable };
  const byId = new Map(places.map((p) => [p.id, p]));
  const leg = makeLegFn(request, prefs, opts.travelTable);
  const policy = makePolicy(ctx, leg);
  const warnings: string[] = [];
  const dates = datesBetween(request.startDate, request.endDate);
  const days: DraftDay[] = dates.map((date, i) => ({
    date,
    weekday: weekdayOf(date),
    ...dayLimits(request, i, dates.length),
    fixed: [],
    free: [],
  }));
  const lastDay = days.length - 1;
  const used = new Set<string>();
  let spent = 0;
  const spend = (p: Place) => {
    spent += p.costPerPerson ?? 0;
  };
  const affordable = (p: Place) =>
    request.budgetPerPerson === null || spent + (p.costPerPerson ?? 0) <= request.budgetPerPerson;

  // Stay: the user's choice. It opens and closes the days around each night.
  const stay = request.stayId ? (byId.get(request.stayId) ?? null) : null;
  if (request.stayId && !stay) {
    warnings.push(`숙소를 장소 목록에서 찾지 못했습니다: ${request.stayId}`);
  }
  if (stay) {
    used.add(stay.id);
    spent += (stay.costPerPerson ?? 0) * lastDay;
  }

  // 사용자가 고른 날(D12). 여행 기간 밖의 날은 없는 것으로 본다.
  const pins = new Map<string, DraftDay>();
  for (const pin of request.pinned ?? []) {
    const day = days.find((d) => d.date === pin.date);
    if (day) pins.set(pin.placeId, day);
  }

  // Fixed items: exact time, never moved. 사용자가 다른 날을 고르면 그날 같은 시각에 둔다.
  const must = [...new Set(request.mustVisit)];
  for (const f of request.fixed) {
    const p = byId.get(f.placeId);
    const day = pins.get(f.placeId) ?? days.find((d) => d.date === f.date);
    if (!p) {
      warnings.push(`시간을 정한 곳을 장소 목록에서 찾지 못했습니다: ${f.placeId}`);
      continue;
    }
    if (!day) {
      warnings.push(`${p.name}: 정한 날짜(${f.date})가 여행 기간 밖입니다.`);
      continue;
    }
    day.fixed.push(
      entry(p, {
        kind: 'fixed',
        mine: must.includes(p.id),
        fixedStart: toMin(f.start),
        fixedEnd: toMin(f.end),
      }),
    );
    used.add(p.id);
    spend(p);
  }

  /** The user's own places on a day so far: must-visits and fixed items. */
  const own = (day: DraftDay): Place[] =>
    [...day.fixed, ...day.free].filter((e) => e.mine || e.kind === 'fixed').map((e) => e.place);

  // Must-visits: always placed, never dropped. 쉬는 날이어도 스스로 다른 날로 옮기지 않는다.
  // 그날 쉬면 conflicts로 묻는다(D12). 사용자가 고른 날이 있으면 그날에 둔다.
  for (const id of must) {
    if (used.has(id)) continue;
    const p = byId.get(id);
    if (!p) {
      warnings.push(`꼭 갈 곳을 장소 목록에서 찾지 못했습니다: ${id}`);
      continue;
    }
    const pinnedDay = pins.get(id);
    if (p.category === 'meal') {
      const options = (pinnedDay ? [pinnedDay] : days).flatMap((day) => SLOTS.map((slot) => ({ day, slot })));
      const open = options.filter((o) => !slotTaken(o.day, o.slot));
      // 쉬는 날은 여는 날처럼 보고 고른다. 다른 날로 옮길지는 사용자가 정한다.
      const fits = (o: { day: DraftDay; slot: MealSlot }) =>
        isClosedOn(p, o.day.weekday)
          ? [0, 1, 2, 3, 4, 5, 6].some((w) => mealFits(p, w, o.slot))
          : mealFits(p, o.day.weekday, o.slot);
      const pick =
        open.find((o) => slotUsable(o.day, o.slot) && fits(o)) ??
        open.find((o) => slotUsable(o.day, o.slot)) ??
        open[0] ??
        options[0]!;
      pick.day.free.push(entry(p, { mine: true, slot: pick.slot }));
    } else if (pinnedDay) {
      pinnedDay.free.push(entry(p, { mine: true }));
    } else {
      const pool = days;
      // Prefer a day that already has something of the user's nearby, so neighbours share a day
      // and far-apart places do not. An empty day counts as a short trip away.
      const room = (d: DraftDay) => d.end - d.start - dayLoad(d);
      const need = stayOf(p) + BUFFER_PER_STOP_MIN;
      const roomy = pool.filter((d) => room(d) >= need);
      const distance = (d: DraftDay): number => {
        const mins = own(d)
          .filter(hasCoords)
          .flatMap((o) => leg(o, p)?.minutes ?? []);
        return mins.length > 0 ? Math.min(...mins) : EMPTY_DAY_DISTANCE_MIN;
      };
      const day = (roomy.length > 0 ? roomy : pool).reduce((a, b) =>
        distance(b) < distance(a) || (distance(b) === distance(a) && room(b) > room(a)) ? b : a,
      );
      day.free.push(entry(p, { mine: true }));
    }
    used.add(id);
    spend(p);
  }

  // Candidates the planner may add on its own. Likes and mood only rank them.
  const likes = new Set([...prefs.likes, ...prefs.mood]);
  const withElder = request.party.withElder;
  const score = (p: Place, day: DraftDay): number => {
    const verified = { verified: 1, partial: 0.5, unverified: 0 }[p.verification.status];
    const easy = withElder ? p.tags.filter((t) => ELDER_EASY_TAGS.includes(t)).length : 0;
    return (
      p.tags.filter((t) => likes.has(t)).length * 2 + verified + easy - policy.near(p, own(day)) / 10
    );
  };
  /** Places the planner may pick on its own, before coordinates and distance are checked. */
  const pickable = (p: Place): boolean => !used.has(p.id) && !policy.excluded(p);
  const ranked = (day: DraftDay, ok: (p: Place) => boolean): Place[] =>
    places
      .filter((p) => pickable(p) && hasCoords(p) && !policy.tooFar(p, own(day)) && ok(p))
      .map((p) => ({ p, s: score(p, day) }))
      .sort((a, b) => b.s - a.s || (a.p.id < b.p.id ? -1 : 1))
      .map((x) => x.p);

  // Meals: one per empty meal window.
  for (const day of days) {
    for (const slot of SLOTS) {
      if (slotTaken(day, slot) || !slotUsable(day, slot)) continue;
      const pick = ranked(
        day,
        (p) => p.category === 'meal' && mealFits(p, day.weekday, slot) && affordable(p),
      )[0];
      if (!pick) {
        // Name the real cause: no coordinates, closed then, too far, over budget, or nothing to pick from.
        const meals = places.filter((p) => p.category === 'meal' && pickable(p));
        const openThen = meals.filter((p) => mealFits(p, day.weekday, slot));
        const noCoords = openThen.filter((p) => !hasCoords(p)).length;
        const why =
          meals.length === 0
            ? '장소 목록에 넣을 식당이 없습니다.'
            : noCoords > 0
              ? `좌표가 없어 넣지 못한 식당이 ${noCoords}곳입니다.`
              : openThen.length === 0
                ? '그 시간에 문 여는 식당이 없습니다.'
                : openThen.every((p) => policy.tooFar(p, own(day)))
                  ? `${policy.capText()} 있는 식당이 없습니다.`
                  : '예산 안에 드는 식당이 없습니다.';
        warnings.push(`${dateLabel(day.date)} ${SLOT_KO[slot]}: ${why}`);
        continue;
      }
      day.free.push(entry(pick, { slot, auto: true }));
      used.add(pick.id);
      spend(pick);
    }
  }

  // Other stops: one per day in turn, so the first day cannot use up the candidates.
  const target = stopTarget(request);
  const autoStops = new Map<DraftDay, Entry[]>(days.map((d) => [d, []]));
  const stops = (day: DraftDay) =>
    [...day.fixed, ...day.free].filter((e) => e.place.category !== 'meal').length;
  const cafes = (day: DraftDay) =>
    [...day.fixed, ...day.free].filter((e) => e.place.category === 'cafe').length;
  const stopOk = (day: DraftDay) => (p: Place) =>
    STOP_CATEGORIES.includes(p.category) &&
    !(p.category === 'cafe' && cafes(day) >= 1) &&
    affordable(p);
  const addStop = (day: DraftDay, p: Place): Entry => {
    const e = entry(p, { auto: true });
    day.free.push(e);
    autoStops.get(day)!.push(e);
    used.add(p.id);
    spend(p);
    return e;
  };
  for (let added = true; added; ) {
    added = false;
    for (const day of days) {
      if (stops(day) >= target) continue;
      const pick = ranked(
        day,
        (p) =>
          stopOk(day)(p) &&
          openIntervals(p, day.weekday)?.length !== 0 &&
          dayLoad(day) + stayOf(p) + BUFFER_PER_STOP_MIN <= day.end - day.start,
      )[0];
      if (!pick) continue;
      addStop(day, pick);
      added = true;
    }
  }

  // Order each day. If the day breaks a rule, take back the planner's own stops while that helps.
  const maxStops = withElder ? target : target + EXTRA_STOPS_FOR_GAPS;
  const planDays: PlanDay[] = days.map((day, i) => {
    const dctx = dayCtxFor(day.date, leg, ctx, i, days.length);
    const parts = (): DayParts => ({
      free: day.free,
      fixed: day.fixed,
      startStay: stay && i > 0 ? entry(stay, { kind: 'stay', mine: true }) : null,
      endStay: stay && i < lastDay ? entry(stay, { kind: 'stay', mine: true }) : null,
    });
    let result = searchOrders(parts(), dctx);
    const added = autoStops.get(day)!;
    while (result.run.violations > 0 && added.length > 0) {
      // Try each of the planner's stops, newest first, and drop the one that helps most.
      let best: { removed: Entry; retry: SearchResult } | null = null;
      for (const removed of [...added].reverse()) {
        const before = day.free;
        day.free = before.filter((e) => e !== removed);
        const retry = searchOrders(parts(), dctx);
        day.free = before;
        if (retry.run.violations < (best?.retry ?? result).run.violations) best = { removed, retry };
      }
      if (!best) break;
      const { removed, retry } = best;
      day.free = day.free.filter((e) => e !== removed);
      added.splice(added.indexOf(removed), 1);
      used.delete(removed.place.id);
      spent -= removed.place.costPerPerson ?? 0;
      result = retry;
    }
    let items = toItems(result.run, dctx);

    // Fill long gaps with a place that is open then, as long as no rule breaks.
    const gapTotal = (its: PlanItem[]) => findGaps(its).reduce((s, g) => s + g.minutes, 0);
    for (let round = 0; round < 8 && stops(day) < maxStops; round++) {
      const gaps = findGaps(items);
      if (gaps.length === 0) break;
      let filled = false;
      for (const gap of gaps) {
        const candidates = ranked(
          day,
          (p) => stopOk(day)(p) && fitsWindow(p, day.weekday, gap.from, gap.to),
        ).slice(0, 5);
        for (const p of candidates) {
          const before = day.free;
          day.free = [...before, entry(p, { auto: true })];
          const retry = searchOrders(parts(), dctx);
          const retryItems = toItems(retry.run, dctx);
          if (retry.run.violations <= result.run.violations && gapTotal(retryItems) < gapTotal(items)) {
            used.add(p.id);
            spend(p);
            result = retry;
            items = retryItems;
            filled = true;
            break;
          }
          day.free = before;
        }
        if (filled) break;
      }
      if (!filled) break;
    }
    return { date: day.date, items, order: orderStats(items, result, byId) };
  });

  // One line for the whole trip: places that could not be used because they have no coordinates.
  const inPlan = new Set(planDays.flatMap((d) => d.items.map((i) => i.placeId)));
  const skipped = places.filter((p) => !hasCoords(p) && !inPlan.has(p.id));
  if (skipped.length > 0) {
    const counts = CATEGORY_ORDER.map((c) => ({
      c,
      n: skipped.filter((p) => p.category === c).length,
    }))
      .filter((x) => x.n > 0)
      .map((x) => `${CATEGORY_KO[x.c]} ${x.n}곳`);
    warnings.push(`좌표가 없는 곳은 자동으로 넣지 못했습니다: ${counts.join(', ')}.`);
  }

  fillAlternatives(planDays, ctx, leg);
  return {
    days: planDays,
    totals: computeTotals(planDays, byId),
    warnings: [...warnings, ...itemWarnings(planDays, ctx)],
    conflicts: findConflicts(planDays, ctx, new Set(pins.keys())),
  };
}

/** 그 요일에 문을 열지 않는다. 영업시간을 모르면 연다고 본다. */
const isClosedOn = (p: Place, weekday: number): boolean => openIntervals(p, weekday)?.length === 0;

/**
 * 사용자의 곳(꼭 갈 곳, 시간 정한 일정)이 쉬는 날에 놓였으면 묻는다(D12).
 * 사용자가 날을 고른 곳은 다시 묻지 않는다. 숙소는 묻지 않는다.
 */
function findConflicts(days: PlanDay[], ctx: PlanContext, pinned: Set<string>): PlanConflict[] {
  const byId = new Map(ctx.places.map((p) => [p.id, p]));
  const out: PlanConflict[] = [];
  for (const day of days) {
    for (const item of day.items) {
      const place = byId.get(item.placeId);
      if (!place || (!item.mine && !item.fixed) || item.placeId === ctx.request.stayId) continue;
      if (pinned.has(item.placeId) || item.status !== 'closed') continue;
      if (out.some((c) => c.placeId === item.placeId)) continue;
      out.push({
        placeId: item.placeId,
        name: item.name,
        date: day.date,
        reason: 'closed',
        fixed: item.fixed,
        candidates: days.map((d) => d.date).filter((d) => d !== day.date && !isClosedOn(place, weekdayOf(d))),
      });
    }
  }
  return out;
}

/** A night-view place the planner could have moved: not fixed, not a meal, not the stay. */
const isNightItem = (item: PlanItem, byId: Map<string, Place>): boolean =>
  !item.fixed &&
  item.category !== 'meal' &&
  item.category !== 'stay' &&
  (byId.get(item.placeId)?.tags.includes(NIGHT_TAG) ?? false);

export function orderStats(
  items: PlanItem[],
  search: Pick<SearchResult, 'worstTravel' | 'considered' | 'method' | 'nightMoved'>,
  byId: Map<string, Place>,
): OrderStats {
  const sum = (mode: 'walk' | 'car') =>
    items.reduce((s, i) => s + (i.legFromPrev?.mode === mode ? i.legFromPrev.minutes : 0), 0);
  const walkMinutes = sum('walk');
  const driveMinutes = sum('car');
  const travelMinutes = walkMinutes + driveMinutes;
  return {
    travelMinutes,
    walkMinutes,
    driveMinutes,
    worstTravelMinutes: Math.max(search.worstTravel, travelMinutes),
    considered: search.considered,
    method: search.method,
    nightMoved: search.nightMoved,
    nightDaytime: items
      .filter((i) => isNightItem(i, byId) && toMin(i.start) < NIGHT_START)
      .map((i) => i.placeId),
  };
}

/** The stay appears at the end of one day and the start of the next. It is charged once, at the end. */
export const isMorningStay = (item: PlanItem, index: number, dayIndex: number): boolean =>
  item.category === 'stay' && index === 0 && dayIndex > 0;

export function computeTotals(days: PlanDay[], byId: Map<string, Place>): Plan['totals'] {
  const totals = { walkMinutes: 0, driveMinutes: 0, costPerPerson: 0, estimatedLegs: 0 };
  days.forEach((day, d) =>
    day.items.forEach((item, i) => {
      if (item.legFromPrev?.mode === 'walk') totals.walkMinutes += item.legFromPrev.minutes;
      if (item.legFromPrev?.mode === 'car') totals.driveMinutes += item.legFromPrev.minutes;
      if (item.legFromPrev?.source === 'estimate') totals.estimatedLegs++;
      if (!isMorningStay(item, i, d)) {
        totals.costPerPerson += byId.get(item.placeId)?.costPerPerson ?? 0;
      }
    }),
  );
  return totals;
}

/** Warnings that can be read off the finished days. Recomputed after a swap. */
export function itemWarnings(days: PlanDay[], ctx: PlanContext): string[] {
  const { request, prefs } = ctx;
  const byId = new Map(ctx.places.map((p) => [p.id, p]));
  const policy = makePolicy(ctx, makeLegFn(request, prefs, ctx.travelTable));
  const inPlan = new Set(days.flatMap((d) => d.items.map((i) => i.placeId)));
  const target = stopTarget(request);
  const out: string[] = [];
  const longWalks: string[] = [];
  const longWalkOver =
    prefs.maxWalkMin !== null ? prefs.maxWalkMin * LONG_WALK_FACTOR : LONG_WALK_MIN;
  let unknownCost = 0;

  days.forEach((day, d) => {
    const weekday = weekdayOf(day.date);
    const { end: dayEnd } = dayLimits(request, d, days.length);
    const label = dateLabel(day.date);

    day.items.forEach((item, i) => {
      const place = byId.get(item.placeId);
      const prev = day.items[i - 1];
      const kept = item.fixed
        ? ' 정한 시간이라 그대로 두었습니다.'
        : item.mine
          ? ' 꼭 갈 곳이라 일정에 남겼습니다.'
          : '';
      if (request.party.withElder && place?.tags.includes(ELDER_CAUTION_TAG) && !isMorningStay(item, i, d)) {
        const note = place.elderNote ? ` "${place.elderNote}"` : '';
        out.push(`${item.name}: 어르신이 다니기 어려울 수 있습니다.${note}`);
      }
      if (place?.tags.includes(CLOSED_DOWN_TAG) && !isMorningStay(item, i, d)) {
        out.push(`${item.name}: 문을 닫았다는 표시가 있습니다. 가기 전에 확인해 주세요.`);
      }
      if (item.status === 'closed') out.push(`${item.name}: ${label}은 쉬는 날입니다.${kept}`);
      if (item.status === 'afterHours') {
        const hours = (place ? (openIntervals(place, weekday) ?? []) : [])
          .map(([o, c]) => `${toHHMM(o)}~${toHHMM(c)}`)
          .join(', ');
        out.push(
          `${item.name}: ${label} ${item.start}~${item.end}에는 문을 열지 않습니다. 이날 여는 시간은 ${hours}입니다.${kept}`,
        );
      }
      if (item.status === 'unverified') out.push(`${item.name}: 확인 전인 곳입니다.`);
      if (prev && item.legFromPrev === null) {
        out.push(`${prev.name} → ${item.name}: 좌표가 없어 이동 시간을 계산하지 못했습니다.`);
      }
      if (item.legFromPrev?.overLimit) {
        out.push(
          `${prev?.name ?? ''} → ${item.name}: 걸어서 ${item.legFromPrev.minutes}분입니다. 한도 ${prefs.maxWalkMin}분을 넘습니다.`,
        );
      }
      if (!prefs.hasCar && item.legFromPrev?.mode === 'walk' && item.legFromPrev.minutes > longWalkOver) {
        longWalks.push(`${prev?.name ?? ''} → ${item.name}(걸어서 ${item.legFromPrev.minutes}분)`);
      }
      if (item.fixed) {
        // The user's time is kept even when it falls outside the trip's own window.
        if (d === 0 && request.arriveAt && toMin(item.start) < toMin(request.arriveAt)) {
          out.push(
            `${item.name}: ${item.start}에 시작하도록 정했는데 도착 시각은 ${request.arriveAt}입니다.${kept}`,
          );
        } else if (prev && toMin(prev.end) + (item.legFromPrev?.minutes ?? 0) > toMin(item.start)) {
          out.push(`${item.name}: 정한 시간 ${item.start}까지 가기 어렵습니다.`);
        }
        if (d === days.length - 1 && request.leaveBy && toMin(item.end) > toMin(request.leaveBy)) {
          out.push(
            `${item.name}: ${item.end}에 끝나도록 정했는데 떠나는 시각은 ${request.leaveBy}입니다.${kept}`,
          );
        }
      }
      if (!item.fixed && item.category !== 'stay') {
        // Times are 'HH:MM', so an item that ran past midnight wraps to a small value.
        const end = toMin(item.end) < toMin(item.start) ? toMin(item.end) + 1440 : toMin(item.end);
        if (end > dayEnd) out.push(`${item.name}: ${toHHMM(dayEnd)}까지 끝나지 않습니다.`);
        if (item.category === 'meal') {
          const start = toMin(item.start);
          const inWindow = SLOTS.some((s) => start >= MEAL_WINDOWS[s][0] && start <= MEAL_WINDOWS[s][1]);
          if (!inWindow) out.push(`${item.name}: 식사 시간에 맞추지 못했습니다.`);
        }
      }
      if (place && isNightItem(item, byId) && toMin(item.start) < NIGHT_START) {
        // Say why a night-view place is in the daytime, so nobody assumes it was moved.
        const duration = stayOf(place);
        const why =
          NIGHT_START + duration > dayEnd
            ? d === days.length - 1 && request.leaveBy
              ? `떠나는 시각(${request.leaveBy}) 전에 저녁 방문이 끝나지 않습니다.`
              : `하루 일정이 ${toHHMM(dayEnd)}에 끝나 저녁 방문이 들어가지 않습니다.`
            : !nightPossible(place, { weekday, dayEnd })
              ? '저녁에는 문을 열지 않습니다.'
              : '저녁에 넣으면 다른 일정과 맞지 않습니다.';
        out.push(`${item.name}: 야경이 좋은 곳이지만 ${item.start}에 넣었습니다. ${why}`);
      }
      if (place && place.costPerPerson === null && !isMorningStay(item, i, d)) unknownCost++;
    });

    // Long gaps: say how long and why.
    const own = ownPlaces(day.items, byId);
    const stopCount = day.items.filter((i) => i.category !== 'meal' && i.category !== 'stay').length;
    for (const gap of findGaps(day.items)) {
      const next = day.items[gap.index]!;
      const left = ctx.places.filter(
        (p) => STOP_CATEGORIES.includes(p.category) && !inPlan.has(p.id) && !policy.excluded(p),
      );
      const located = left.filter(hasCoords);
      const openThen = located.filter((p) => fitsWindow(p, weekday, gap.from, gap.to));
      const cause =
        isNightItem(next, byId) && toMin(next.start) >= NIGHT_START
          ? `야경이 좋은 ${next.name}에 맞춰 저녁까지 기다립니다.`
          : stopCount >= target
            ? request.party.withElder
              ? `어르신과 함께라 하루 ${target}곳까지만 넣었습니다.`
              : `하루에 가는 곳을 ${stopCount}곳까지만 넣었습니다.`
            : left.length === 0
              ? '넣을 곳이 남아 있지 않습니다.'
              : located.length === 0
                ? '남은 곳은 좌표가 없어 넣지 못했습니다.'
                : openThen.length === 0
                  ? '그 시간에 문 여는 곳이 남아 있지 않습니다.'
                  : openThen.every((p) => policy.tooFar(p, own))
                    ? `${policy.capText()} 갈 곳이 남아 있지 않습니다.`
                    : '시간에 맞게 넣을 곳을 찾지 못했습니다.';
      out.push(
        `${label} ${toHHMM(gap.from)}~${toHHMM(gap.to)}: ${gap.minutes}분이 빕니다. ${cause}`,
      );
    }
  });

  if (longWalks.length > 0) {
    out.push(
      `대중교통 시간은 아직 알 수 없습니다. 걸어가기에 먼 구간이 ${longWalks.length}곳 있습니다: ${longWalks.join(', ')}.`,
    );
  }
  if (unknownCost > 0) {
    out.push(`경비를 모르는 곳이 ${unknownCost}곳 있습니다. 합계에서 뺐습니다.`);
  }
  const budget = request.budgetPerPerson;
  if (budget !== null) {
    const over = computeTotals(days, byId).costPerPerson - budget;
    if (over > 0) out.push(`한 사람 경비가 예산보다 ${won(over)}원 많습니다.`);
  }
  return out;
}

function reasonFor(
  alt: Place,
  delta: Alternative['delta'],
  hoursKnown: boolean,
  prefs: Prefs,
): string {
  const travel = delta.walkMinutes + delta.driveMinutes;
  const liked = alt.tags.find((t) => prefs.likes.includes(t) || prefs.mood.includes(t));
  const { unknown } = delta;
  let text: string;
  // An unknown part is never the reason: the number behind it is not a real difference.
  if (!unknown.travel && travel < 0 && delta.driveMinutes === 0) {
    text = `걷는 시간이 ${-travel}분 줄어듭니다.`;
  } else if (!unknown.travel && travel < 0) text = `이동 시간이 ${-travel}분 줄어듭니다.`;
  else if (!unknown.travel && delta.walkMinutes < 0) {
    text = `걷는 시간이 ${-delta.walkMinutes}분 줄어듭니다.`;
  } else if (!unknown.cost && delta.costPerPerson < 0) {
    text = `한 사람에 ${won(-delta.costPerPerson)}원 덜 듭니다.`;
  } else if (liked) text = `좋아하는 '${liked}'에 맞는 곳입니다.`;
  else text = hoursKnown ? '이 시간에 문을 여는 같은 종류의 곳입니다.' : '같은 종류의 곳입니다.';
  if (!hoursKnown) text += ' 여는 시간은 확인 전입니다.';
  if (unknown.travel) text += ' 이동 시간은 알 수 없습니다.';
  if (unknown.cost) text += ' 경비는 알 수 없습니다.';
  if (alt.verification.status === 'unverified') text += ' 확인 전인 곳입니다.';
  return text;
}

/**
 * Fills alternatives for every item the planner chose (not mine, not fixed).
 * An alternative obeys the same limits as an auto-pick: tags, distance cap and, without a car,
 * the walk limit. `pin` puts one place first for one item: the place a swap just replaced.
 */
export function fillAlternatives(
  days: PlanDay[],
  ctx: PlanContext,
  leg: LegFn,
  pin?: { dayIndex: number; itemIndex: number; placeId: string },
): void {
  const { prefs } = ctx;
  const byId = new Map(ctx.places.map((p) => [p.id, p]));
  const policy = makePolicy(ctx, leg);
  const used = new Set(days.flatMap((d) => d.items.map((i) => i.placeId)));
  if (ctx.request.stayId) used.add(ctx.request.stayId);

  days.forEach((day, d) => {
    const weekday = weekdayOf(day.date);
    const own = ownPlaces(day.items, byId);
    day.items.forEach((item, i) => {
      item.alternatives = [];
      if (item.mine || item.fixed || item.category === 'stay') return;
      const current = byId.get(item.placeId);
      const prevItem = day.items[i - 1];
      const nextItem = day.items[i + 1];
      const prev = prevItem ? byId.get(prevItem.placeId) : undefined;
      const next = nextItem ? byId.get(nextItem.placeId) : undefined;
      const start = toMin(item.start);
      const pinnedId = pin && pin.dayIndex === d && pin.itemIndex === i ? pin.placeId : null;

      const minutes = (legs: (TravelEstimate | null)[], mode: 'walk' | 'car') =>
        legs.reduce((s, l) => s + (l?.mode === mode ? l.minutes : 0), 0);
      const oldLegs = [item.legFromPrev, nextItem?.legFromPrev ?? null];
      const oldUnknown =
        (prevItem !== undefined && item.legFromPrev === null) ||
        (nextItem !== undefined && nextItem.legFromPrev === null);

      const scored = ctx.places
        .filter((p) => p.category === item.category && !used.has(p.id))
        .flatMap((p) => {
          const pinned = p.id === pinnedId;
          if (!pinned && (policy.excluded(p) || !hasCoords(p) || policy.tooFar(p, own))) return [];
          const ivs = openIntervals(p, weekday);
          const openNow = ivs === null || ivs.some(([o, c]) => o <= start && start + stayOf(p) <= c);
          if (!openNow && !pinned) return [];
          const newLegs = [prev ? leg(prev, p) : null, next ? leg(p, next) : null];
          // Without a car the walk limit is a limit on alternatives too.
          if (
            !pinned &&
            !prefs.hasCar &&
            prefs.maxWalkMin !== null &&
            newLegs.some((l) => l !== null && l.minutes > prefs.maxWalkMin!)
          ) {
            return [];
          }
          const unknown = {
            travel:
              oldUnknown ||
              (prev !== undefined && newLegs[0] === null) ||
              (next !== undefined && newLegs[1] === null),
            cost: p.costPerPerson === null || (current?.costPerPerson ?? null) === null,
          };
          const delta = {
            walkMinutes: minutes(newLegs, 'walk') - minutes(oldLegs, 'walk'),
            driveMinutes: minutes(newLegs, 'car') - minutes(oldLegs, 'car'),
            costPerPerson: (p.costPerPerson ?? 0) - (current?.costPerPerson ?? 0),
            unknown,
          };
          const sure = ivs !== null && p.verification.status !== 'unverified';
          return [{ p, delta, hoursKnown: ivs !== null, tier: pinned ? 0 : sure ? 1 : 2 }];
        })
        .sort(
          (a, b) =>
            a.tier - b.tier ||
            a.delta.walkMinutes + a.delta.driveMinutes - (b.delta.walkMinutes + b.delta.driveMinutes) ||
            a.delta.costPerPerson - b.delta.costPerPerson ||
            (a.p.id < b.p.id ? -1 : 1),
        );

      item.alternatives = scored.slice(0, MAX_ALTERNATIVES).map(({ p, delta, hoursKnown }) => ({
        placeId: p.id,
        name: p.name,
        reason: reasonFor(p, delta, hoursKnown, prefs),
        delta,
      }));
    });
  });
}
