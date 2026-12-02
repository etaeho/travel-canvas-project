import type { Prefs } from '@needed/core';
import type { Draft } from './draft';

/** One alternative the person took. Kept by date and place so it can be replayed on a fresh plan. */
export interface AppliedSwap {
  date: string;
  fromPlaceId: string;
  toPlaceId: string;
}

/** Everything needed to show the same itinerary again after a reload. */
export interface Session {
  draft: Draft;
  swaps: AppliedSwap[];
  /** true once "일정 만들기" was pressed */
  planned: boolean;
}

const PREFS_KEY = 'needed.prefs.v1';
const SESSION_KEY = 'needed.session.v2';

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** Stored prefs, or null when the text is not prefs. Old prefs keep their waiting limit: it is not used. */
export function parsePrefs(v: unknown): Prefs | null {
  if (!isObject(v)) return null;
  const { maxWalkMin, maxWaitMin, hasCar, likes, mood } = v;
  const limit = (x: unknown): x is number | null => x === null || typeof x === 'number';
  const tags = (x: unknown): x is string[] => Array.isArray(x) && x.every((t) => typeof t === 'string');
  if (!limit(maxWalkMin) || typeof hasCar !== 'boolean' || !tags(likes)) return null;
  return {
    maxWalkMin,
    maxWaitMin: limit(maxWaitMin) ? maxWaitMin : null,
    hasCar,
    likes,
    mood: tags(mood) ? mood : [],
  };
}

function parseDraft(v: unknown): Draft | null {
  if (!isObject(v)) return null;
  const ok =
    typeof v.city === 'string' &&
    typeof v.startDate === 'string' &&
    typeof v.endDate === 'string' &&
    typeof v.count === 'number' &&
    typeof v.withElder === 'boolean' &&
    (v.budgetPerPerson === null || typeof v.budgetPerPerson === 'number') &&
    typeof v.arriveAt === 'string' &&
    typeof v.leaveBy === 'string' &&
    (v.stayId === null || typeof v.stayId === 'string') &&
    Array.isArray(v.picks) &&
    v.picks.every((p) => isObject(p) && typeof p.placeId === 'string' && (p.fixed === null || isObject(p.fixed))) &&
    isObject(v.overrides);
  if (!ok) return null;
  return { ...(v as unknown as Draft), title: typeof v.title === 'string' ? v.title : null };
}

/** A stored session, or null when it cannot be trusted. Swaps that are not well formed are left out. */
export function parseSession(v: unknown): Session | null {
  if (!isObject(v)) return null;
  const draft = parseDraft(v.draft);
  if (!draft) return null;
  const swaps = (Array.isArray(v.swaps) ? v.swaps : []).filter(
    (s): s is AppliedSwap =>
      isObject(s) && typeof s.date === 'string' && typeof s.fromPlaceId === 'string' && typeof s.toPlaceId === 'string',
  );
  return { draft, swaps, planned: v.planned === true };
}

/** Adds a swap. Going straight back to the place just left cancels the earlier swap. */
export function addSwap(swaps: AppliedSwap[], next: AppliedSwap): AppliedSwap[] {
  const last = swaps[swaps.length - 1];
  if (last && last.date === next.date && last.fromPlaceId === next.toPlaceId && last.toPlaceId === next.fromPlaceId) {
    return swaps.slice(0, -1);
  }
  return [...swaps, next];
}

function read(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage can be blocked. The app still works for this visit.
  }
}

export const loadPrefs = (): Prefs | null => parsePrefs(read(PREFS_KEY));
export const savePrefs = (prefs: Prefs): void => write(PREFS_KEY, prefs);
export const loadSession = (): Session | null => parseSession(read(SESSION_KEY));
export const saveSession = (session: Session): void => write(SESSION_KEY, session);
