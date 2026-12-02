import type { Prefs, TripRequest } from '@needed/core';
import type { PrefsOverrides } from '@needed/core';
import { nightsLabel, tripDates, won } from './format';

type Pick_<T, K extends keyof T> = { [P in K]: T[P] };

export interface Pick {
  placeId: string;
  /** null: the planner chooses the time */
  fixed: { date: string; start: string; end: string } | null;
}

/** What the person typed into the question screens. */
export interface Draft {
  /** A name the person did not type, e.g. the example's. null: built from the answers. */
  title: string | null;
  city: string;
  startDate: string;
  endDate: string;
  count: number;
  withElder: boolean;
  /** KRW per person. null: not given */
  budgetPerPerson: number | null;
  /** 'HH:MM' or '' when not known */
  arriveAt: string;
  leaveBy: string;
  stayId: string | null;
  picks: Pick[];
  overrides: PrefsOverrides;
}

export function draftFromRequest(
  request: TripRequest,
  overrides: PrefsOverrides = {},
  title: string | null = null,
): Draft {
  const ids = [...new Set([...request.mustVisit, ...request.fixed.map((f) => f.placeId)])];
  return {
    title,
    city: request.city,
    startDate: request.startDate,
    endDate: request.endDate,
    count: request.party.count,
    withElder: request.party.withElder,
    budgetPerPerson: request.budgetPerPerson,
    arriveAt: request.arriveAt ?? '',
    leaveBy: request.leaveBy ?? '',
    stayId: request.stayId,
    picks: ids.map((placeId) => {
      const f = request.fixed.find((x) => x.placeId === placeId);
      return { placeId, fixed: f ? { date: f.date, start: f.start, end: f.end } : null };
    }),
    overrides,
  };
}

/** Every picked place is a must-visit. A pick with a time is also a fixed item. */
export function buildRequest(draft: Draft): TripRequest {
  const dates = tripDates(draft.startDate, draft.endDate);
  const request: TripRequest = {
    city: draft.city,
    startDate: draft.startDate,
    endDate: draft.endDate,
    party: { count: draft.count, withElder: draft.withElder },
    budgetPerPerson: draft.budgetPerPerson,
    stayId: draft.stayId,
    mustVisit: draft.picks.map((p) => p.placeId),
    fixed: draft.picks.flatMap((p) =>
      p.fixed && dates.includes(p.fixed.date) ? [{ placeId: p.placeId, ...p.fixed }] : [],
    ),
  };
  if (draft.arriveAt) request.arriveAt = draft.arriveAt;
  if (draft.leaveBy) request.leaveBy = draft.leaveBy;
  return request;
}

/** Upper limit of the budget field, in 만 원. Guards against typing 원 into a 만 원 field. */
export const BUDGET_MAX_MANWON = 1000;
export const COUNT_MIN = 1;
export const COUNT_MAX = 30;

/** The first Saturday after `today` and the Sunday after it. today: 'YYYY-MM-DD'. */
export function nextWeekend(today: string): { startDate: string; endDate: string } {
  const d = new Date(`${today}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return { startDate: '', endDate: '' };
  const untilSat = (6 - d.getUTCDay() + 7) % 7 || 7;
  const day = (n: number) => new Date(d.getTime() + n * 86_400_000).toISOString().slice(0, 10);
  return { startDate: day(untilSat), endDate: day(untilSat + 1) };
}

/** What a new visitor starts from. Nothing of anyone else's trip. */
export function blankDraft(today: string): Draft {
  return {
    title: null,
    city: '경주',
    ...nextWeekend(today),
    count: 2,
    withElder: false,
    budgetPerPerson: null,
    arriveAt: '',
    leaveBy: '',
    stayId: null,
    picks: [],
    overrides: {},
  };
}

/** "경주 1박 2일". The example keeps its own name. */
export function tripTitle(draft: Pick_<Draft, 'title' | 'city' | 'startDate' | 'endDate'>): string {
  if (draft.title) return draft.title;
  const nights = nightsLabel(draft.startDate, draft.endDate);
  return nights ? `${draft.city} ${nights}` : `${draft.city} 여행`;
}

/**
 * After the dates change: a pick fixed to a date outside the trip keeps its place and loses its time.
 * unfixed lists those place ids. Nothing changes while the dates are not a valid range.
 */
export function reconcilePicks(
  picks: Pick[],
  startDate: string,
  endDate: string,
): { picks: Pick[]; unfixed: string[] } {
  const dates = tripDates(startDate, endDate);
  if (dates.length === 0) return { picks, unfixed: [] };
  const unfixed: string[] = [];
  const next = picks.map((p) => {
    if (!p.fixed || dates.includes(p.fixed.date)) return p;
    unfixed.push(p.placeId);
    return { ...p, fixed: null };
  });
  return unfixed.length > 0 ? { picks: next, unfixed } : { picks, unfixed };
}

/** What the count field holds after typing stops. Empty or junk falls back to the last good value. */
export function clampCount(text: string, fallback: number): number {
  const n = Math.round(Number(text));
  if (text.trim() === '' || !Number.isFinite(n)) return fallback;
  return Math.max(COUNT_MIN, Math.min(COUNT_MAX, n));
}

/** The count while typing. null: not a usable number yet, keep the last one. */
export function countWhileTyping(text: string): number | null {
  if (!/^\d+$/.test(text.trim())) return null;
  const n = Number(text);
  return n >= COUNT_MIN && n <= COUNT_MAX ? n : null;
}

export interface BudgetInput {
  /** KRW per person. null: no budget, or the text is not usable */
  value: number | null;
  /** the full amount in 원, shown next to the field */
  echo: string | null;
  problem: string | null;
}

/** Reads the budget field. The unit is 만 원. */
export function readBudget(text: string): BudgetInput {
  const t = text.trim();
  if (t === '') return { value: null, echo: null, problem: null };
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0) {
    return { value: null, echo: null, problem: '예산은 0보다 큰 숫자로 넣어 주세요.' };
  }
  if (n > BUDGET_MAX_MANWON) {
    return {
      value: null,
      echo: null,
      problem: `예산 칸의 단위는 만 원입니다. ${won(BUDGET_MAX_MANWON * 10000)}까지 넣을 수 있습니다.`,
    };
  }
  const value = Math.round(n * 10000);
  return { value, echo: `한 사람 ${won(value)}`, problem: null };
}

/** Problems with the trip screen that stop the next step. Korean, one line each. */
export function tripProblems(draft: Draft): string[] {
  const out: string[] = [];
  if (!draft.startDate || !draft.endDate) out.push('가는 날과 오는 날을 넣어 주세요.');
  else if (tripDates(draft.startDate, draft.endDate).length === 0) {
    out.push('오는 날이 가는 날보다 빠릅니다.');
  }
  if (!Number.isInteger(draft.count) || draft.count < COUNT_MIN) out.push('인원은 1명부터입니다.');
  if (draft.budgetPerPerson !== null && draft.budgetPerPerson > BUDGET_MAX_MANWON * 10000) {
    out.push(`예산은 ${won(BUDGET_MAX_MANWON * 10000)}까지 넣을 수 있습니다.`);
  }
  return out;
}

/** Problems with the picks screen. A date outside the trip is not one: reconcilePicks clears it. */
export function pickProblems(draft: Draft, nameOf: (id: string) => string): string[] {
  const out: string[] = [];
  for (const p of draft.picks) {
    if (!p.fixed) continue;
    const name = nameOf(p.placeId);
    if (!p.fixed.start || !p.fixed.end) out.push(`${name}: 시작과 끝 시각을 모두 넣어 주세요.`);
    else if (p.fixed.end <= p.fixed.start) out.push(`${name}: 끝 시각이 시작 시각보다 늦어야 합니다.`);
  }
  return out;
}

/** Keeps only the override keys that are switched on. */
export function setOverride<K extends keyof Prefs>(
  overrides: PrefsOverrides,
  key: K,
  value: Prefs[K] | undefined,
): PrefsOverrides {
  const next: PrefsOverrides = { ...overrides };
  if (value === undefined) delete next[key];
  else next[key] = value;
  return next;
}
