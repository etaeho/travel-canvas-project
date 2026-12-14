import type { Prefs } from '@needed/core';
import type { Pin } from './conflicts';
import type { Draft } from './draft';
import { parsePlaceOverrides, type PlaceOverrides } from './overrides';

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
  /** 여행 묶음 번호(05의 5절). AI 알아보기 결과와 작업 기록을 이 여행에 묶는다 */
  spaceId: string;
  /** 충돌 값 고르기에서 고른 값(05의 4-7절). 이 여행에만 쓴다 */
  placeOverrides: PlaceOverrides;
  /** 맞지 않는 꼭 갈 곳에 사용자가 고른 날(결정 D12) */
  pins: Pin[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isSpaceId = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

/** 새 여행 묶음 번호. crypto.randomUUID가 없는 곳(https가 아닌 주소)에서도 만든다 */
export function newSpaceId(): string {
  const c = globalThis.crypto;
  if (typeof c?.randomUUID === 'function') return c.randomUUID();
  const b = new Uint8Array(16);
  c.getRandomValues(b);
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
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

/**
 * A stored session, or null when it cannot be trusted. Swaps that are not well formed are left out.
 * 옛 세션에는 spaceId, placeOverrides, pins가 없다. 번호는 새로 만들고, 고른 값과 날은 비운다.
 */
export function parseSession(v: unknown): Session | null {
  if (!isObject(v)) return null;
  const draft = parseDraft(v.draft);
  if (!draft) return null;
  const swaps = (Array.isArray(v.swaps) ? v.swaps : []).filter(
    (s): s is AppliedSwap =>
      isObject(s) && typeof s.date === 'string' && typeof s.fromPlaceId === 'string' && typeof s.toPlaceId === 'string',
  );
  return {
    draft,
    swaps,
    planned: v.planned === true,
    spaceId: isSpaceId(v.spaceId) ? v.spaceId : newSpaceId(),
    placeOverrides: parsePlaceOverrides(v.placeOverrides),
    pins: (Array.isArray(v.pins) ? v.pins : []).filter(
      (p): p is Pin => isObject(p) && typeof p.placeId === 'string' && typeof p.date === 'string',
    ),
  };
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
