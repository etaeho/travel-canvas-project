import type { Place, Prefs, TravelTable, TripRequest } from '@needed/core';
import matrixJson from '../../../data/gyeongju/drive-matrix.json';
import placesJson from '../../../data/gyeongju/places.json';
import tripJson from '../../../data/gyeongju/trip-2026-12-05.json';

export const PLACES = placesJson as Place[];
/** Real driving times between places. Walking is still estimated. */
export const TRAVEL_TABLE: TravelTable = { source: matrixJson.source, minutes: matrixJson.minutes, meters: matrixJson.meters };

/** The family trip. Loaded only when the person asks for the example. */
export const EXAMPLE_TITLE: string = tripJson.title;
export const EXAMPLE_REQUEST = tripJson.request as TripRequest;

/** What a first-time visitor starts from. maxWaitMin is not asked: the planner has no waiting data. */
export const START_PREFS: Prefs = { maxWalkMin: 10, maxWaitMin: null, hasCar: true, likes: [], mood: [] };

const pickable = PLACES.filter((p) => p.category !== 'stay');
const tagsInData = new Set(pickable.flatMap((p) => p.tags));

/**
 * Choices for "좋아하는 것". Each is a tag on a place the planner can pick,
 * and each changes a plan (src/lib/choices.test.ts checks both).
 */
export const LIKE_TAGS = ['한식', '한옥', '야경', '유네스코', '사찰', '박물관', '고분', '실내', '전통차', '베이커리'].filter(
  (t) => tagsInData.has(t),
);

/** Each of these gives a different plan (src/lib/choices.test.ts). */
export const WALK_CHOICES = [5, 10, 15, 20, 30];

const byId = new Map(PLACES.map((p) => [p.id, p]));
export const placeOf = (id: string): Place | undefined => byId.get(id);
export const nameOf = (id: string): string => byId.get(id)?.name ?? id;
