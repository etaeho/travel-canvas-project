// 일정의 장소 하나를 알아보기 요청으로 바꾼다(05의 2절 LookupRequest).
// 할 일(tasks)은 비워 둔다. 서버가 장소 종류와 앞 장소로 정한다.
import type { Place } from '@needed/core';
import type { LookupRequest } from '@needed/lookup';

type PlaceLike = Pick<Place, 'id' | 'name' | 'category' | 'address' | 'lat' | 'lng'>;

/** 그날 바로 앞 장소. 데이터에 없으면 이름만 */
export function fromPlace(place: PlaceLike | undefined, name: string, mode: 'walk' | 'car'): NonNullable<LookupRequest['from']> {
  return { name: place?.name ?? name, lat: place?.lat ?? null, lng: place?.lng ?? null, mode };
}

export function lookupRequest(place: PlaceLike, city: string, date: string, from: LookupRequest['from']): LookupRequest {
  return {
    placeId: place.id,
    place: { name: place.name, category: place.category, city, address: place.address, lat: place.lat, lng: place.lng },
    date,
    from,
  };
}

/** 장소 열쇠(서버의 Space.latest와 같다): placeId, 없으면 이름|날짜 */
export const resultKey = (request: Pick<LookupRequest, 'placeId' | 'place' | 'date'>): string =>
  request.placeId ?? `${request.place.name}|${request.date}`;
