// data/gyeongju/places.json을 읽기만 한다(05의 3절, B3). 충돌 찾기에 쓴다.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Place } from '@needed/core';

export const DEFAULT_PLACES_PATH = fileURLToPath(new URL('../../../data/gyeongju/places.json', import.meta.url));

/** 장소 번호 → 장소 */
export function loadPlaces(path: string = DEFAULT_PLACES_PATH): ReadonlyMap<string, Place> {
  const list = JSON.parse(readFileSync(path, 'utf8')) as Place[];
  return new Map(list.map((p) => [p.id, p]));
}
