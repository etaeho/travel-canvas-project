import { describe, expect, it } from 'vitest';
import { mergePrefs, planTrip } from '@needed/core';
import { EXAMPLE_REQUEST as DEFAULT_REQUEST, PLACES, START_PREFS as DEFAULT_PREFS, nameOf } from '../data';
import { budgetLine, costView, unknownLegCount } from './cost';
import {
  blankDraft,
  buildRequest,
  clampCount,
  countWhileTyping,
  draftFromRequest,
  nextWeekend,
  pickProblems,
  readBudget,
  reconcilePicks,
  setOverride,
  tripProblems,
  tripTitle,
} from './draft';
import { won } from './format';

const GALBI = 'gj-yeongyang-sutbul-galbi';
// The example trip lives in the data file and changes with it. Derive expectations from it.
const FIXED_IDS = DEFAULT_REQUEST.fixed.map((f) => f.placeId);
const PICK_IDS = [...new Set([...FIXED_IDS, ...DEFAULT_REQUEST.mustVisit])];
const galbiIndex = (picks: { placeId: string }[]) => picks.findIndex((p) => p.placeId === GALBI);

describe('draft', () => {
  it('starts from the family request with the fixed dinner as a pick', () => {
    const draft = draftFromRequest(DEFAULT_REQUEST);
    expect(draft.startDate).toBe('2026-12-05');
    expect(draft.count).toBe(5);
    expect(draft.withElder).toBe(true);
    expect(draft.arriveAt).toBe('16:30');
    expect(draft.leaveBy).toBe(DEFAULT_REQUEST.leaveBy ?? '');
    expect(draft.picks.map((p) => p.placeId).sort()).toEqual([...PICK_IDS].sort());
    expect(draft.picks[galbiIndex(draft.picks)]).toEqual({ placeId: GALBI, fixed: { date: '2026-12-05', start: '18:00', end: '19:30' } });
  });

  it('builds a request the planner accepts, and leaves unknown times out', () => {
    const request = buildRequest(draftFromRequest(DEFAULT_REQUEST));
    expect(request.fixed).toEqual(DEFAULT_REQUEST.fixed);
    expect([...request.mustVisit].sort()).toEqual([...PICK_IDS].sort());
    expect(request.arriveAt).toBe('16:30');
    expect(request.leaveBy).toBe(DEFAULT_REQUEST.leaveBy);
    // A blank leave time must be left out of the request.
    const blank = buildRequest({ ...draftFromRequest(DEFAULT_REQUEST), leaveBy: '' });
    expect('leaveBy' in blank).toBe(false);
    const plan = planTrip(request, DEFAULT_PREFS, PLACES);
    const dinner = plan.days[0]!.items.find((i) => i.placeId === GALBI);
    expect(dinner?.start).toBe('18:00');
    expect(dinner?.fixed).toBe(true);
    expect(dinner?.mine).toBe(true);
  });

  it('keeps a pick without a time as a must-visit only', () => {
    const draft = draftFromRequest(DEFAULT_REQUEST);
    draft.picks.push({ placeId: 'gj-bulguksa', fixed: null });
    const request = buildRequest(draft);
    expect(request.mustVisit).toContain('gj-bulguksa');
    expect(request.mustVisit).toHaveLength(PICK_IDS.length + 1);
    expect(request.fixed).toHaveLength(DEFAULT_REQUEST.fixed.length);
  });

  it('finds problems on the trip screen, in the words on the screen', () => {
    const draft = draftFromRequest(DEFAULT_REQUEST);
    expect(tripProblems(draft)).toEqual([]);
    expect(tripProblems({ ...draft, endDate: '2026-12-04' })).toEqual(['오는 날이 가는 날보다 빠릅니다.']);
    expect(tripProblems({ ...draft, startDate: '' })).toEqual(['가는 날과 오는 날을 넣어 주세요.']);
    expect(tripProblems({ ...draft, count: 0 })).toHaveLength(1);
    expect(tripProblems({ ...draft, budgetPerPerson: 50_000_000 })).toHaveLength(1);
  });

  it('finds problems with a fixed time', () => {
    const draft = draftFromRequest(DEFAULT_REQUEST);
    expect(pickProblems(draft, nameOf)).toEqual([]);
    draft.picks[galbiIndex(draft.picks)]!.fixed = { date: '2026-12-05', start: '19:00', end: '18:00' };
    const problems = pickProblems(draft, nameOf);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('영양숯불갈비');
  });

  it('never blocks on a date outside the trip: the request leaves that time out', () => {
    const draft = draftFromRequest(DEFAULT_REQUEST);
    draft.picks[galbiIndex(draft.picks)]!.fixed = { date: '2026-12-09', start: '18:00', end: '19:30' };
    expect(pickProblems(draft, nameOf)).toEqual([]);
    const request = buildRequest(draft);
    expect(request.fixed.map((f) => f.placeId)).not.toContain(GALBI);
    expect(request.fixed).toHaveLength(DEFAULT_REQUEST.fixed.length - 1);
    expect(request.mustVisit).toContain(GALBI);
  });

  it('marks only the switched-on keys as this-trip-only', () => {
    let overrides = setOverride({}, 'hasCar', false);
    overrides = setOverride(overrides, 'maxWalkMin', 30);
    expect(mergePrefs(DEFAULT_PREFS, overrides).overriddenKeys.sort()).toEqual(['hasCar', 'maxWalkMin']);
    overrides = setOverride(overrides, 'maxWalkMin', undefined);
    const merged = mergePrefs(DEFAULT_PREFS, overrides);
    expect(merged.overriddenKeys).toEqual(['hasCar']);
    expect(merged.effective.maxWalkMin).toBe(DEFAULT_PREFS.maxWalkMin);
  });
});

describe('costView', () => {
  const request = buildRequest({ ...draftFromRequest(DEFAULT_REQUEST), stayId: 'gj-hwangnamgwan' });
  const plan = planTrip(request, DEFAULT_PREFS, PLACES);
  const view = costView(plan, PLACES);

  it('adds up to the total the planner gives', () => {
    expect(view.matchesPlan).toBe(true);
  });
  it('lists places with no known cost instead of counting them as free', () => {
    const names = view.rows.flatMap((r) => r.unknown);
    expect(names).toContain('영양숯불갈비');
    expect(names.filter((n) => n === '황남관 한옥마을')).toHaveLength(1);
    expect(view.unknownCount).toBe(names.length);
  });
  it('counts legs with no known time, not the first stop of a day', () => {
    const expected = plan.days.reduce(
      (s, d) => s + d.items.slice(1).filter((i) => i.legFromPrev === null).length,
      0,
    );
    expect(unknownLegCount(plan)).toBe(expected);
    // The real data no longer has unknown legs, so check the rule on a small hand-made plan too.
    const sample = { days: [{ items: [{ legFromPrev: null }, { legFromPrev: null }, { legFromPrev: { minutes: 5 } }] }] };
    expect(unknownLegCount(sample as never)).toBe(1);
  });
});

describe('blank start', () => {
  it('starts with nothing of anyone else\'s trip', () => {
    const draft = blankDraft('2026-12-02');
    expect(draft).toMatchObject({
      title: null,
      count: 2,
      withElder: false,
      budgetPerPerson: null,
      arriveAt: '',
      leaveBy: '',
      stayId: null,
      picks: [],
      overrides: {},
    });
    expect(tripProblems(draft)).toEqual([]);
    const request = buildRequest(draft);
    expect(request.mustVisit).toEqual([]);
    expect(request.fixed).toEqual([]);
    expect('arriveAt' in request).toBe(false);
  });
  it('suggests the coming weekend', () => {
    expect(nextWeekend('2026-12-02')).toEqual({ startDate: '2026-12-05', endDate: '2026-12-06' });
    expect(nextWeekend('2026-12-05')).toEqual({ startDate: '2026-12-12', endDate: '2026-12-13' });
    expect(nextWeekend('2026-12-06')).toEqual({ startDate: '2026-12-12', endDate: '2026-12-13' });
    expect(nextWeekend('')).toEqual({ startDate: '', endDate: '' });
  });
  it('names the trip from the answers, and keeps the example\'s own name', () => {
    expect(tripTitle(blankDraft('2026-12-02'))).toBe('경주 1박 2일');
    expect(tripTitle({ ...blankDraft('2026-12-02'), endDate: '2026-12-05' })).toBe('경주 당일');
    expect(tripTitle({ ...blankDraft('2026-12-02'), endDate: '' })).toBe('경주 여행');
    expect(tripTitle(draftFromRequest(DEFAULT_REQUEST, {}, '경주 가족 여행'))).toBe('경주 가족 여행');
  });
});

describe('reconcilePicks', () => {
  const picks = [
    { placeId: GALBI, fixed: { date: '2026-12-05', start: '18:00', end: '19:30' } },
    { placeId: 'gj-bulguksa', fixed: null },
  ];
  it('keeps the pick and clears a time on a date outside the trip', () => {
    const out = reconcilePicks(picks, '2026-12-12', '2026-12-13');
    expect(out.unfixed).toEqual([GALBI]);
    expect(out.picks).toEqual([
      { placeId: GALBI, fixed: null },
      { placeId: 'gj-bulguksa', fixed: null },
    ]);
  });
  it('changes nothing when the date is still inside', () => {
    const out = reconcilePicks(picks, '2026-12-04', '2026-12-05');
    expect(out.unfixed).toEqual([]);
    expect(out.picks).toBe(picks);
  });
  it('waits while the dates are not a valid range', () => {
    expect(reconcilePicks(picks, '2026-12-13', '2026-12-12').picks).toBe(picks);
    expect(reconcilePicks(picks, '', '2026-12-12').picks).toBe(picks);
  });
});

describe('count field', () => {
  it('lets a number be retyped: empty is not a count yet', () => {
    expect(countWhileTyping('')).toBeNull();
    expect(countWhileTyping('3')).toBe(3);
    expect(countWhileTyping('0')).toBeNull();
    expect(countWhileTyping('31')).toBeNull();
    expect(countWhileTyping('abc')).toBeNull();
  });
  it('clamps when typing stops', () => {
    expect(clampCount('', 5)).toBe(5);
    expect(clampCount('3', 5)).toBe(3);
    expect(clampCount('0', 5)).toBe(1);
    expect(clampCount('99', 5)).toBe(30);
    expect(clampCount('x', 5)).toBe(5);
  });
});

describe('budget', () => {
  it('reads 만 원 and echoes the full amount', () => {
    expect(readBudget('')).toEqual({ value: null, echo: null, problem: null });
    expect(readBudget('10')).toEqual({ value: 100000, echo: '한 사람 100,000원', problem: null });
    expect(readBudget('12.5').value).toBe(125000);
  });
  it('stops an amount typed in 원', () => {
    const out = readBudget('150000');
    expect(out.value).toBeNull();
    expect(out.problem).toContain('만 원');
    expect(readBudget('-1').problem).not.toBeNull();
  });
  it('never says how much is left while a cost is unknown', () => {
    expect(budgetLine(6000, null, 2, won)).toBeNull();
    expect(budgetLine(6000, 100000, 0, won)).toEqual({ text: '예산 100,000원 중 94,000원 남습니다.', over: false });
    const unknown = budgetLine(6000, 100000, 3, won)!;
    expect(unknown.text).not.toContain('남습니다');
    expect(unknown.text).toContain('3곳');
    expect(budgetLine(120000, 100000, 3, won)).toEqual({
      text: '아는 값만으로도 예산 100,000원을 20,000원 넘습니다.',
      over: true,
    });
  });
});

describe('costView with several nights', () => {
  it('lists a stay once among the unknown costs', () => {
    const request = buildRequest({
      ...blankDraft('2026-12-02'),
      startDate: '2026-12-04',
      endDate: '2026-12-06',
      stayId: 'gj-hwangnamgwan',
    });
    const view = costView(planTrip(request, DEFAULT_PREFS, PLACES), PLACES);
    const names = view.rows.flatMap((r) => r.unknown);
    expect(names.filter((n) => n === '황남관 한옥마을')).toHaveLength(1);
    expect(new Set(names).size).toBe(names.length);
    expect(view.unknownCount).toBe(names.length);
  });
});
