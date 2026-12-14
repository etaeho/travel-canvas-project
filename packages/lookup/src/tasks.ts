// 장소 종류별 할 일(03-dialog.md 2절 표).

import type { Category } from '@needed/core';
import type { LookupTask } from './types';

/** 예약 페이지를 보지 않는 종류 */
const NO_BOOKING: readonly Category[] = ['cafe', 'bar'];

/** 웨이팅이 "해당 없음"인 종류 */
const NO_WAITING: readonly Category[] = ['sight', 'stay'];

/** 종류와 앞 장소 여부로 할 일을 정한다. route는 그날 바로 앞 장소가 있을 때만 한다 */
export function tasksFor(category: Category, hasFrom: boolean): LookupTask[] {
  const tasks: LookupTask[] = ['place'];
  if (hasFrom) tasks.push('route');
  tasks.push('reviews');
  if (!NO_BOOKING.includes(category)) tasks.push('booking');
  return tasks;
}

/** 웨이팅을 알아볼 종류인가. 거짓이면 카드에 "해당 없음" */
export function waitingApplies(category: Category): boolean {
  return !NO_WAITING.includes(category);
}
