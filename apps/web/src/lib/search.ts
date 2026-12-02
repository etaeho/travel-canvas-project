import type { Category, Place } from '@needed/core';
import { CATEGORY_LABEL } from './format';

/** Everyday words for each kind of place. */
const CATEGORY_WORDS: Record<Category, string[]> = {
  sight: ['볼거리', '명소', '관광', '구경', '유적'],
  meal: ['식당', '맛집', '식사', '밥', '음식'],
  cafe: ['카페', '커피', '찻집'],
  activity: ['체험', '놀거리'],
  bar: ['술집', '술'],
  stay: ['숙소', '호텔', '숙박'],
};

const norm = (s: string): string => s.toLowerCase().replace(/\s+/g, '');

/** The kinds of place a word names. "맛집" → ['meal'] */
export function categoriesFor(query: string): Category[] {
  const q = norm(query);
  if (q === '') return [];
  return (Object.keys(CATEGORY_WORDS) as Category[]).filter((c) =>
    [CATEGORY_LABEL[c], ...CATEGORY_WORDS[c]].some((w) => w.includes(q) || q.includes(w)),
  );
}

/** Places whose name, tag or kind matches. An empty query matches all. */
export function searchPlaces(places: Place[], query: string): Place[] {
  const q = norm(query);
  if (q === '') return places;
  const kinds = categoriesFor(query);
  return places.filter(
    (p) => norm(p.name).includes(q) || p.tags.some((t) => norm(t).includes(q)) || kinds.includes(p.category),
  );
}

/** One line for when nothing matches: what the search can find. */
export function searchHelp(places: Place[]): string {
  const count = new Map<string, number>();
  for (const p of places) for (const t of p.tags) count.set(t, (count.get(t) ?? 0) + 1);
  const tags = [...count.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([t]) => t);
  return `찾지 못했습니다. 이름, 종류(볼거리·식당·카페·체험), 특징(${tags.join('·')} 등)으로 찾을 수 있습니다.`;
}
