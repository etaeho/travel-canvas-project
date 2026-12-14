// Claude에게 주는 첫 사용자 메시지. 장소, 날짜, 할 일만 담는다. 페이지 글은 넣지 않는다.
import type { Category } from '@needed/core';
import { waitingApplies, type LookupRequest, type LookupTask } from '@needed/lookup';

const CATEGORY_NAMES: Record<Category, string> = {
  sight: '볼거리',
  meal: '식사',
  cafe: '카페',
  bar: '술집',
  activity: '체험',
  stay: '숙소',
};

const WEEKDAYS = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];

/** 'YYYY-MM-DD' → 요일. 모양이 틀리면 null */
function weekdayOf(date: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return Number.isNaN(d.getTime()) ? null : (WEEKDAYS[d.getUTCDay()] ?? null);
}

function taskLines(request: LookupRequest, task: LookupTask): string[] {
  const category = request.place.category;
  switch (task) {
    case 'place':
      return [
        category === 'stay'
          ? '- 장소 찾기와 확인: 이름(name), 주소(address), 체크인·체크아웃 시각(hours), 휴무일(closedDays), 주차(parking)'
          : '- 장소 찾기와 확인: 이름(name), 주소(address), 그날 영업시간(hours), 휴무일(closedDays), 주차(parking)',
      ];
    case 'route': {
      if (!request.from) return [];
      const how = request.from.mode === 'car' ? '차로' : '걸어서';
      return [`- 길찾기: ${request.from.name}에서 이 장소까지 ${how} 걸리는 시간과 거리(travel)`];
    }
    case 'reviews':
      return [
        waitingApplies(category)
          ? '- 후기: 후기 요지(reviewSummary)와 웨이팅(waiting)'
          : '- 후기: 후기 요지(reviewSummary). 웨이팅은 알아보지 않는다',
      ];
    case 'booking':
      return ['- 예약: 예약이 꼭 필요한지, 예약 없이 가도 되는지, 예약 안내 페이지 주소(booking)'];
  }
}

export function userMessage(request: LookupRequest, tasks: readonly LookupTask[]): string {
  const { place } = request;
  const weekday = weekdayOf(request.date);
  const lines = [
    '알아볼 장소',
    `- 이름: ${place.name}`,
    `- 종류: ${CATEGORY_NAMES[place.category]}`,
    `- 도시: ${place.city}`,
    `- 주소: ${place.address ?? '주소 모름'}`,
    `- 여행 날짜: ${request.date}${weekday ? ` (${weekday})` : ''}`,
    '',
    '할 일 목록',
    ...tasks.flatMap((t) => taskLines(request, t)),
    '',
    '괄호 안은 report_findings에 적을 칸 이름이다.',
  ];
  return lines.join('\n');
}
