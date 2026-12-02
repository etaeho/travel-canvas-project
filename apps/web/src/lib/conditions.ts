import type { Prefs, TripRequest } from '@needed/core';
import { limitLabel, manwon } from './format';

export interface Condition {
  label: string;
  value: string;
}

/** The answers that shaped the plan, in the words of the question screens. */
export function conditionList(request: TripRequest, prefs: Prefs): Condition[] {
  const likes = [...new Set([...prefs.likes, ...prefs.mood])];
  return [
    { label: '걷는 한도', value: limitLabel(prefs.maxWalkMin) },
    { label: '차', value: prefs.hasCar ? '가져감' : '없음' },
    { label: '어르신', value: request.party.withElder ? '함께 감' : '없음' },
    { label: '도착', value: request.arriveAt ?? '정하지 않음' },
    { label: '출발', value: request.leaveBy ?? '정하지 않음' },
    { label: '예산', value: request.budgetPerPerson === null ? '없음' : `1인 ${manwon(request.budgetPerPerson)}` },
    { label: '꼭 갈 곳', value: request.mustVisit.length > 0 ? `${request.mustVisit.length}곳` : '없음' },
    { label: '좋아하는 것', value: likes.length > 0 ? likes.join(', ') : '고르지 않음' },
  ];
}
