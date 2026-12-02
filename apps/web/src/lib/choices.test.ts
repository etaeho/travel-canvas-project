import { describe, expect, it } from 'vitest';
import type { Plan, Prefs } from '@needed/core';
import { EXAMPLE_REQUEST, LIKE_TAGS, PLACES, START_PREFS, TRAVEL_TABLE, WALK_CHOICES } from '../data';
import { conditionList } from './conditions';
import { blankDraft, buildRequest, draftFromRequest, type Draft } from './draft';
import { buildPlan } from './plan';

// Every choice on the question screens must be able to change a plan. Checked against the planner.
const blank = blankDraft('2026-12-02');
const scenes: { name: string; draft: Draft; prefs: Prefs }[] = [
  { name: '둘이서 1박 2일', draft: blank, prefs: START_PREFS },
  { name: '당일', draft: { ...blank, endDate: blank.startDate }, prefs: START_PREFS },
  { name: '어르신과', draft: { ...blank, withElder: true }, prefs: START_PREFS },
  { name: '차 없이', draft: blank, prefs: { ...START_PREFS, hasCar: false } },
  { name: '숙소를 정하고', draft: { ...blank, stayId: 'gj-hwangnamgwan' }, prefs: START_PREFS },
  { name: '예시 가족 여행', draft: draftFromRequest(EXAMPLE_REQUEST), prefs: START_PREFS },
];

const shape = (plan: Plan): string =>
  JSON.stringify(
    plan.days.map((d) =>
      d.items.map((i) => [i.placeId, i.start, i.legFromPrev?.mode, i.legFromPrev?.minutes, i.alternatives.map((a) => a.placeId)]),
    ),
  );
const cache = new Map<string, string>();
const plan = (draft: Draft, prefs: Prefs): string => {
  const key = JSON.stringify([draft, prefs]);
  if (!cache.has(key)) cache.set(key, shape(buildPlan(draft, prefs, [], PLACES, TRAVEL_TABLE).plan));
  return cache.get(key)!;
};

describe('좋아하는 것', () => {
  it('offers only tags that a place the planner can pick has', () => {
    const tags = new Set(PLACES.filter((p) => p.category !== 'stay').flatMap((p) => p.tags));
    expect(LIKE_TAGS.length).toBeGreaterThan(0);
    for (const t of LIKE_TAGS) expect(tags.has(t), t).toBe(true);
  });
  it.each(LIKE_TAGS)('%s changes a plan in at least one scene', (tag) => {
    const changed = scenes.some((s) => plan(s.draft, s.prefs) !== plan(s.draft, { ...s.prefs, likes: [tag] }));
    expect(changed).toBe(true);
  });
});

describe('한 번에 걷는 시간', () => {
  it('offers only limits that give different plans', () => {
    const plans = WALK_CHOICES.map((w) => plan(blank, { ...START_PREFS, maxWalkMin: w }));
    expect(new Set(plans).size).toBe(WALK_CHOICES.length);
  });
});

describe('conditionList', () => {
  it('repeats the answers that shaped the example plan', () => {
    const request = buildRequest(draftFromRequest(EXAMPLE_REQUEST));
    const list = Object.fromEntries(conditionList(request, START_PREFS).map((c) => [c.label, c.value]));
    expect(list).toEqual({
      '걷는 한도': '10분까지',
      차: '가져감',
      어르신: '함께 감',
      도착: '16:30',
      출발: EXAMPLE_REQUEST.leaveBy ?? '정하지 않음',
      예산: '없음',
      '꼭 갈 곳': `${request.mustVisit.length}곳`,
      '좋아하는 것': '고르지 않음',
    });
  });
  it('says so when a condition was not given', () => {
    const list = Object.fromEntries(
      conditionList(buildRequest({ ...blank, budgetPerPerson: 100000 }), { ...START_PREFS, hasCar: false, likes: ['한식'] }).map((c) => [
        c.label,
        c.value,
      ]),
    );
    expect(list['도착']).toBe('정하지 않음');
    expect(list['예산']).toBe('1인 10만 원');
    expect(list['차']).toBe('없음');
    expect(list['꼭 갈 곳']).toBe('없음');
    expect(list['좋아하는 것']).toBe('한식');
  });
});
