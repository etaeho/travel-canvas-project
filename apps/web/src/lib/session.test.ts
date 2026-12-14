import { describe, expect, it } from 'vitest';
import { PLACES, START_PREFS, TRAVEL_TABLE, EXAMPLE_REQUEST } from '../data';
import { blankDraft, draftFromRequest } from './draft';
import { buildPlan } from './plan';
import { parseRoute, resolveScreen } from './route';
import { addSwap, parsePrefs, parseSession, type AppliedSwap } from './session';

describe('routes', () => {
  it('reads plain screen names from the address', () => {
    expect(parseRoute('#prefs')).toBe('prefs');
    expect(parseRoute('#trip')).toBe('trip');
    expect(parseRoute('#picks')).toBe('picks');
    expect(parseRoute('#plan')).toBe('plan');
    expect(parseRoute('')).toBeNull();
    expect(parseRoute('#else')).toBeNull();
  });
  it('asks for the taste first when none is saved', () => {
    expect(resolveScreen('plan', { hasPrefs: false, planned: true, canPlan: true })).toBe('prefs');
  });
  it('opens the itinerary again when one was made', () => {
    expect(resolveScreen(null, { hasPrefs: true, planned: true, canPlan: true })).toBe('plan');
    expect(resolveScreen(null, { hasPrefs: true, planned: false, canPlan: true })).toBe('trip');
  });
  it('does not show an itinerary that was never made or cannot be made', () => {
    expect(resolveScreen('plan', { hasPrefs: true, planned: false, canPlan: true })).toBe('trip');
    expect(resolveScreen('plan', { hasPrefs: true, planned: true, canPlan: false })).toBe('trip');
    expect(resolveScreen('picks', { hasPrefs: true, planned: false, canPlan: true })).toBe('picks');
  });
});

describe('stored values', () => {
  it('round-trips a session through JSON', () => {
    const session = {
      draft: draftFromRequest(EXAMPLE_REQUEST, {}, '경주 가족 여행'),
      swaps: [{ date: '2026-12-06', fromPlaceId: 'a', toPlaceId: 'b' }],
      planned: true,
      spaceId: '6f1f5c1e-8a51-4c43-9d3c-2b6f7d0c4a11',
      placeOverrides: {},
      pins: [{ placeId: 'gj-donggungwon', date: '2026-12-06' }],
    };
    expect(parseSession(JSON.parse(JSON.stringify(session)))).toEqual(session);
  });
  it('reads chosen days, drops broken ones, and starts old sessions with none', () => {
    const base = { draft: blankDraft('2026-12-02'), swaps: [], planned: true };
    expect(parseSession(base)?.pins).toEqual([]);
    const out = parseSession({ ...base, pins: [{ placeId: 'a', date: '2026-12-06' }, { placeId: 1 }, 'x'] });
    expect(out?.pins).toEqual([{ placeId: 'a', date: '2026-12-06' }]);
  });
  it('rejects what is not a session and drops broken swaps', () => {
    expect(parseSession(null)).toBeNull();
    expect(parseSession({ draft: { startDate: 1 } })).toBeNull();
    const out = parseSession({ draft: blankDraft('2026-12-02'), swaps: [{ date: 1 }, 'x'], planned: 'yes' });
    expect(out?.swaps).toEqual([]);
    expect(out?.planned).toBe(false);
  });
  it('keeps old prefs usable, with or without the waiting limit', () => {
    expect(parsePrefs({ maxWalkMin: 10, maxWaitMin: 20, hasCar: true, likes: [], mood: ['야경'] })).toEqual({
      maxWalkMin: 10,
      maxWaitMin: 20,
      hasCar: true,
      likes: [],
      mood: ['야경'],
    });
    expect(parsePrefs({ maxWalkMin: 10, hasCar: false, likes: ['한식'] })).toEqual({
      maxWalkMin: 10,
      maxWaitMin: null,
      hasCar: false,
      likes: ['한식'],
      mood: [],
    });
    expect(parsePrefs({ hasCar: 'yes' })).toBeNull();
  });
});

describe('swaps', () => {
  it('cancels a swap when the person goes straight back', () => {
    const a: AppliedSwap = { date: '2026-12-06', fromPlaceId: 'x', toPlaceId: 'y' };
    expect(addSwap([], a)).toEqual([a]);
    expect(addSwap([a], { date: '2026-12-06', fromPlaceId: 'y', toPlaceId: 'x' })).toEqual([]);
    expect(addSwap([a], { date: '2026-12-06', fromPlaceId: 'y', toPlaceId: 'z' })).toHaveLength(2);
  });

  const draft = draftFromRequest(EXAMPLE_REQUEST);
  const fresh = buildPlan(draft, START_PREFS, [], PLACES, TRAVEL_TABLE);
  const target = fresh.plan.days
    .flatMap((d) => d.items.map((item) => ({ date: d.date, item })))
    .find((x) => !x.item.mine && !x.item.fixed && x.item.alternatives.length > 0);

  it('has something to swap in the example trip', () => {
    expect(target).toBeDefined();
  });

  it('takes the same alternative again on a fresh plan', () => {
    const swap = { date: target!.date, fromPlaceId: target!.item.placeId, toPlaceId: target!.item.alternatives[0]!.placeId };
    const built = buildPlan(draft, START_PREFS, [swap], PLACES, TRAVEL_TABLE);
    expect(built.applied).toEqual([swap]);
    expect(built.dropped).toEqual([]);
    const ids = built.plan.days.find((d) => d.date === swap.date)!.items.map((i) => i.placeId);
    expect(ids).toContain(swap.toPlaceId);
    expect(ids).not.toContain(swap.fromPlaceId);
    // Built twice, it is the same plan: a reload shows what was on screen.
    expect(buildPlan(draft, START_PREFS, [swap], PLACES, TRAVEL_TABLE).plan).toEqual(built.plan);
  });

  it('keeps a swap that still applies after the conditions change', () => {
    const swap = { date: target!.date, fromPlaceId: target!.item.placeId, toPlaceId: target!.item.alternatives[0]!.placeId };
    const built = buildPlan({ ...draft, count: 4, budgetPerPerson: null }, START_PREFS, [swap], PLACES, TRAVEL_TABLE);
    expect(built.applied).toEqual([swap]);
  });

  it('reports a swap that no longer applies instead of failing', () => {
    const gone = { date: '2027-01-01', fromPlaceId: target!.item.placeId, toPlaceId: 'gj-bulguksa' };
    const unknown = { date: target!.date, fromPlaceId: 'no-such-place', toPlaceId: 'gj-bulguksa' };
    const built = buildPlan(draft, START_PREFS, [gone, unknown], PLACES, TRAVEL_TABLE);
    expect(built.dropped).toEqual([gone, unknown]);
    expect(built.applied).toEqual([]);
    expect(built.plan).toEqual(fresh.plan);
  });

  it('never swaps a place the person picked', () => {
    const fixed = fresh.plan.days.flatMap((d) => d.items.map((item) => ({ date: d.date, item }))).find((x) => x.item.fixed)!;
    const swap = { date: fixed.date, fromPlaceId: fixed.item.placeId, toPlaceId: 'gj-bulguksa' };
    expect(buildPlan(draft, START_PREFS, [swap], PLACES, TRAVEL_TABLE).dropped).toEqual([swap]);
  });
});
