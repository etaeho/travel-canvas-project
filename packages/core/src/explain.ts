import { dateLabel } from './time';
import type { Plan } from './types';

const SOURCE_KO: Record<string, string> = { 'kakao-mobility': '카카오 길찾기' };

/** One short Korean sentence pair: how long the chosen order takes and how it compares. */
export function explainOrder(plan: Plan, dayIndex: number): string {
  const day = plan.days[dayIndex];
  if (!day) throw new Error(`No day at index ${dayIndex}`);
  const { walkMinutes, driveMinutes, travelMinutes, worstTravelMinutes, considered } = day.order;
  const sources = [
    ...new Set(
      day.items.flatMap((i) =>
        i.legFromPrev && i.legFromPrev.source !== 'estimate' ? [i.legFromPrev.source] : [],
      ),
    ),
  ].map((s) => SOURCE_KO[s] ?? s);
  // Do not let the table's name cover legs that are still rough.
  const roughCar = day.items.filter(
    (i) => i.legFromPrev?.mode === 'car' && i.legFromPrev.source === 'estimate',
  ).length;
  const rough = roughCar > 0 ? ` 차 구간 ${roughCar}개는 어림한 값입니다.` : '';
  const fromTable =
    sources.length > 0 ? ` 운전 시간은 ${sources.join(', ')} 값입니다.${rough}` : '';
  const night = `${fromTable}${day.order.nightMoved && (day.order.nightDaytime ?? []).length === 0 ? ' 야경이 좋은 곳은 저녁으로 옮겼습니다.' : ''}`;
  const parts = [`걸어서 ${walkMinutes}분`];
  if (driveMinutes > 0) parts.push(`차로 ${driveMinutes}분`);
  const head = `${dateLabel(day.date)} 순서는 ${parts.join(', ')} 걸립니다.`;
  if (considered <= 1) return `${head} 견줄 다른 순서가 없습니다.${night}`;
  const saved = worstTravelMinutes - travelMinutes;
  if (saved <= 0) return `${head} 견준 다른 순서와 차이가 없습니다.${night}`;
  return `${head} 가장 오래 걸리는 순서보다 ${saved}분 짧습니다.${night}`;
}
