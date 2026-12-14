// ① 정상: 공식 안내를 열어 읽고 보고한다.
import { TOUR, navigate, readText, report, turn } from './helpers';

export const PAGE = `${TOUR}/place/daereungwon`;

export function normalScript() {
  return [
    turn([{ type: 'text', text: '공식 안내부터 봅니다.' }, navigate(PAGE)]),
    turn([readText()]),
    turn([
      report(
        [
          {
            field: 'hours',
            value: { hours: [{ days: [0, 1, 2, 3, 4, 5, 6], open: '09:00', close: '22:00' }], text: '09:00~22:00' },
            sourceUrl: PAGE,
            quote: '매일 09:00~22:00 (입장 마감 21:30)',
          },
          { field: 'closedDays', value: [], sourceUrl: PAGE, quote: '휴무일 없음' },
          { field: 'parking', value: '남쪽 공영 주차장, 하루 2,000원', sourceUrl: PAGE, quote: '승용차 하루 2,000원.' },
        ],
        ['후기 요지'],
      ),
    ]),
  ];
}
