// 충돌 값 고르기(05의 4-7절). 사용자가 고른 값은 이 여행에만 둔다. data/ 파일은 고치지 않는다(B3).
// 일정을 짜기 전에 장소 목록의 사본에 덮어쓰고, 계산은 @needed/core가 한다.
import type { Place } from '@needed/core';
import type { Conflict, FieldStatus, Hours } from '@needed/lookup';

export type OverrideField = Conflict['field'];

/** 고른 값 하나와 그 근거 */
export interface ChosenValue {
  field: OverrideField;
  value: Hours | number[] | string;
  status: FieldStatus;
  sourceUrl: string | null;
  checkedAt: string | null;
}

export type PlaceOverride = Partial<Record<OverrideField, ChosenValue>>;
/** 장소 번호 → 고른 값들 */
export type PlaceOverrides = Record<string, PlaceOverride>;

const FIELDS: readonly OverrideField[] = ['hours', 'closedDays', 'address'];
const RANK: Record<FieldStatus, number> = { unverified: 0, partial: 1, verified: 2 };
const isStatus = (v: unknown): v is FieldStatus => typeof v === 'string' && v in RANK;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const TIME = /^\d{2}:\d{2}$/;
const isDays = (v: unknown): v is number[] => Array.isArray(v) && v.every((d) => Number.isInteger(d) && d >= 0 && d <= 6);
const isHours = (v: unknown): v is Hours =>
  Array.isArray(v) &&
  v.length > 0 &&
  v.every((h) => isObject(h) && isDays(h.days) && typeof h.open === 'string' && TIME.test(h.open) && typeof h.close === 'string' && TIME.test(h.close));

/** 그 칸에 맞는 모양인가 */
function fits(field: OverrideField, v: unknown): boolean {
  if (field === 'hours') return isHours(v);
  if (field === 'closedDays') return isDays(v);
  return typeof v === 'string' && v.trim() !== '';
}

/** 충돌의 새 값을 고른 값으로. 모양이 틀렸으면 null(고를 수 없다) */
export function overrideFromConflict(conflict: Conflict): ChosenValue | null {
  const raw = conflict.found.value as unknown;
  const value = conflict.field === 'hours' && isObject(raw) ? raw.hours : raw;
  if (!fits(conflict.field, value)) return null;
  return {
    field: conflict.field,
    value: value as ChosenValue['value'],
    status: conflict.found.status,
    sourceUrl: conflict.found.sourceUrl,
    checkedAt: conflict.found.checkedAt,
  };
}

/** 고른 값을 넣거나(값), 니디드 값으로 돌린다(remove). 빈 장소는 지운다 */
export function setOverride(
  overrides: PlaceOverrides,
  placeId: string,
  change: ChosenValue | { field: OverrideField; remove: true } | null,
): PlaceOverrides {
  if (!change) return overrides;
  const current: PlaceOverride = { ...(overrides[placeId] ?? {}) };
  if ('remove' in change) delete current[change.field];
  else current[change.field] = change;
  const next = { ...overrides };
  if (Object.keys(current).length === 0) delete next[placeId];
  else next[placeId] = current;
  return next;
}

/** 지금 어느 쪽 값으로 일정을 짜는가 */
export function chosenSide(overrides: PlaceOverrides, placeId: string, conflict: Conflict): 'ours' | 'found' {
  const chosen = overrides[placeId]?.[conflict.field];
  const candidate = overrideFromConflict(conflict);
  return chosen && candidate && JSON.stringify(chosen.value) === JSON.stringify(candidate.value) ? 'found' : 'ours';
}

/**
 * 고른 값을 덮어쓴 장소 목록의 사본. 원래 배열과 장소 객체는 건드리지 않는다.
 * 덮어쓴 장소의 확인 상태는 고른 값의 상태다. 여럿이면 가장 낮은 것.
 */
export function applyOverrides(places: Place[], overrides: PlaceOverrides): Place[] {
  if (Object.keys(overrides).length === 0) return places;
  return places.map((p) => {
    const chosen = FIELDS.flatMap((f) => (overrides[p.id]?.[f] ? [overrides[p.id]![f]!] : []));
    if (chosen.length === 0) return p;
    const next: Place = { ...p, verification: { ...p.verification, sources: [...p.verification.sources] } };
    for (const c of chosen) {
      if (c.field === 'hours') next.hours = (c.value as Hours).map((h) => ({ ...h, days: [...h.days] }));
      else if (c.field === 'closedDays') next.closedDays = [...(c.value as number[])];
      else next.address = c.value as string;
    }
    const lowest = chosen.reduce((a, c) => (RANK[c.status] < RANK[a] ? c.status : a), 'verified' as FieldStatus);
    const urls = chosen.flatMap((c) => (c.sourceUrl ? [c.sourceUrl] : []));
    const dates = chosen.flatMap((c) => (c.checkedAt ? [c.checkedAt.slice(0, 10)] : [])).sort();
    next.verification.status = lowest;
    next.verification.sources = [...new Set([...urls, ...p.verification.sources])];
    next.verification.checkedAt = dates.at(-1) ?? p.verification.checkedAt;
    return next;
  });
}

/** 저장된 고른 값. 모양이 틀린 것은 뺀다 */
export function parsePlaceOverrides(v: unknown): PlaceOverrides {
  if (!isObject(v)) return {};
  const out: PlaceOverrides = {};
  for (const [placeId, raw] of Object.entries(v)) {
    if (!isObject(raw)) continue;
    const entry: PlaceOverride = {};
    for (const field of FIELDS) {
      const c = raw[field];
      if (!isObject(c) || !fits(field, c.value) || !isStatus(c.status)) continue;
      entry[field] = {
        field,
        value: c.value as ChosenValue['value'],
        status: c.status,
        sourceUrl: typeof c.sourceUrl === 'string' ? c.sourceUrl : null,
        checkedAt: typeof c.checkedAt === 'string' ? c.checkedAt : null,
      };
    }
    if (Object.keys(entry).length > 0) out[placeId] = entry;
  }
  return out;
}
