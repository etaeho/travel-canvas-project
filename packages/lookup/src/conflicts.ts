// data/의 장소 값과 새로 찾은 값이 다른 줄을 찾는다(05의 4-1절 9단계).
// 영업시간, 휴무일, 주소만 비교한다.

import type { Place } from '@needed/core';
import type { Conflict, FieldValue, Hours, HoursValue, LookupResult } from './types';

/** 충돌로 올릴 만한 찾은 값인가. 근거 없는 값으로 사용자를 흔들지 않는다 */
function usable<T>(found: FieldValue<T> | undefined): found is FieldValue<T> & { value: T } {
  return found !== undefined && found.value !== null && found.status !== 'unverified';
}

/** 요일 하나마다 'd HH:MM-HH:MM' 한 줄로 펼쳐 정렬한다. 묶음과 순서 차이를 없앤다 */
function hoursKey(hours: Hours): string {
  const lines = hours.flatMap((h) => h.days.map((d) => `${d} ${h.open}-${h.close}`));
  return JSON.stringify([...new Set(lines)].sort());
}

function daysKey(days: number[]): string {
  return JSON.stringify([...new Set(days)].sort((a, b) => a - b));
}

/** 시·도 이름. 긴 이름은 붙어 있어도 지우고, 짧은 이름은 뒤에 공백이 있을 때만 지운다 */
const PROVINCE_LONG =
  /^(서울특별시|부산광역시|대구광역시|인천광역시|광주광역시|대전광역시|울산광역시|세종특별자치시|경기도|강원특별자치도|강원도|충청북도|충청남도|전북특별자치도|전라북도|전라남도|경상북도|경상남도|제주특별자치도)/;
const PROVINCE_SHORT = /^(서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주)(?=\s)/;

/**
 * 주소 비교용. 앞의 시·도 이름(경상북도, 경북)을 떼고 공백을 모두 없앤다.
 * 그래서 "경상북도 경주시 …", "경북 경주시 …", "경주시 …"는 같다.
 * 도로명과 지번처럼 적는 방식이 다르면 다른 주소로 본다.
 */
export function normalizeAddress(address: string): string {
  const t = address.trim().replace(PROVINCE_LONG, '').replace(PROVINCE_SHORT, '');
  return t.replace(/\s+/g, '');
}

export function findConflicts(place: Place, fields: LookupResult['fields']): Conflict[] {
  const ours = (value: unknown): Conflict['ours'] => ({
    value,
    status: place.verification.status,
    sources: [...place.verification.sources],
  });
  const conflicts: Conflict[] = [];

  // data/의 값이 null이면 찾은 값은 새 값이다. 충돌이 아니다.
  const hours: FieldValue<HoursValue> | undefined = fields.hours;
  if (place.hours !== null && usable(hours) && hoursKey(place.hours) !== hoursKey(hours.value.hours)) {
    conflicts.push({ field: 'hours', ours: ours(place.hours), found: hours });
  }

  const closed = fields.closedDays;
  if (usable(closed) && daysKey(place.closedDays) !== daysKey(closed.value)) {
    conflicts.push({ field: 'closedDays', ours: ours(place.closedDays), found: closed });
  }

  const address = fields.address;
  if (
    place.address !== null &&
    usable(address) &&
    normalizeAddress(place.address) !== normalizeAddress(address.value)
  ) {
    conflicts.push({ field: 'address', ours: ours(place.address), found: address });
  }

  return conflicts;
}
