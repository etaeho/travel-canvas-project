import type { PlanConflict } from '@needed/core';
import type { Draft } from './draft';
import { dateLabel, objectParticle } from './format';

/** 사용자가 고른 날(결정 D12). 옮기기와 그대로 두기를 모두 이것으로 적는다 */
export interface Pin {
  placeId: string;
  date: string;
}

/** 한 곳에 고른 날은 하나다. 다시 고르면 바꾼다 */
export function setPin(pins: Pin[], placeId: string, date: string): Pin[] {
  return [...pins.filter((p) => p.placeId !== placeId), { placeId, date }];
}

/** 빼기. 사용자가 고른 경우에만 부른다 */
export function removePick(draft: Draft, pins: Pin[], placeId: string): { draft: Draft; pins: Pin[] } {
  return {
    draft: { ...draft, picks: draft.picks.filter((p) => p.placeId !== placeId) },
    pins: pins.filter((p) => p.placeId !== placeId),
  };
}

/** 끝 글자에 받침이 있는가. 한글이 아니면 null. ㄹ 받침이면 'rieul' */
function finalOf(word: string): 'none' | 'rieul' | 'other' | null {
  const code = word.trim().charCodeAt(word.trim().length - 1) - 0xac00;
  if (Number.isNaN(code) || code < 0 || code > 11171) return null;
  const f = code % 28;
  return f === 0 ? 'none' : f === 8 ? 'rieul' : 'other';
}

/** '동궁원' → '동궁원은', '빛꾸리' → '빛꾸리는' */
function topic(word: string): string {
  const f = finalOf(word);
  return `${word}${f === null ? '은(는)' : f === 'none' ? '는' : '은'}`;
}

/** "경주 동궁원은 12월 7일(월)에 쉽니다. 어떻게 할까요?" */
export function conflictQuestion(c: Pick<PlanConflict, 'name' | 'date'>): string {
  return `${topic(c.name)} ${dateLabel(c.date)}에 쉽니다. 어떻게 할까요?`;
}

/** "12월 8일(화)로". 요일 글자를 보고 '로'와 '으로'를 고른다 */
export function toDay(date: string): string {
  const label = dateLabel(date);
  const f = finalOf(label.replace(/\)$/, ''));
  return `${label}${f === 'other' ? '으로' : '로'}`;
}

/** "12월 8일(화)로 옮기기" */
export const moveLabel = (date: string): string => `${toDay(date)} 옮기기`;

/** 고른 뒤 알리는 말 */
export function choiceNotice(choice: 'move' | 'keep' | 'remove', c: Pick<PlanConflict, 'name' | 'date'>, to?: string): string {
  if (choice === 'move' && to) return `${objectParticle(c.name)} ${toDay(to)} 옮겨 일정을 다시 짰습니다.`;
  if (choice === 'keep') return `${topic(c.name)} ${dateLabel(c.date)}에 그대로 둡니다. 쉬는 날이니 가기 전에 확인해 주세요.`;
  return `${objectParticle(c.name)} 꼭 갈 곳에서 뺐습니다. 일정을 다시 짰습니다.`;
}
