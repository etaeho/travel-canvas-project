import { describe, expect, it } from 'vitest';
import type { AgentReport, PageRecord } from '../src/index';
import { gradeField, gradeReport, normalizeForQuote } from '../src/index';

// 페이지 글과 값은 모두 시험용이다.
const OFFICIAL = 'https://www.gyeongju.go.kr/tour/page.do?mnu_uid=2292';
const BLOG = 'https://blog.naver.com/someone/1';
const AD_BLOG = 'https://blog.naver.com/someone/2';
const FAKE_OFFICIAL = 'https://tour.gyeongju.go.kr.test/daereungwon';

function page(url: string, text: string, sponsored = false): PageRecord {
  return { url, text, fetchedAt: '2026-12-05T09:00:00+09:00', sponsored };
}

const pages = new Map<string, PageRecord>([
  [OFFICIAL, page(OFFICIAL, '대릉원\n관람시간  09:00~22:00\n연중무휴')],
  [BLOG, page(BLOG, '부모님과 다녀왔다. 관람시간 09:00~22:00 이었다.')],
  [AD_BLOG, page(AD_BLOG, '소정의 원고료를 받아 작성. 관람시간 09:00~23:00', true)],
  [FAKE_OFFICIAL, page(FAKE_OFFICIAL, '관람시간 09:00~22:00')],
]);

type Finding = AgentReport['findings'][number];
const hours = (sourceUrl: string, quote: string, value: unknown = '09:00~22:00'): Finding => ({
  field: 'hours',
  value,
  sourceUrl,
  quote,
});

describe('normalizeForQuote', () => {
  it('공백, 줄바꿈, 전각 공백을 없앤다', () => {
    expect(normalizeForQuote(' 관람시간\n09:00 ~　22:00\t')).toBe('관람시간09:00~22:00');
  });

  it('대소문자는 그대로 둔다', () => {
    expect(normalizeForQuote('Open 9AM')).toBe('Open9AM');
  });
});

describe('gradeField', () => {
  it('① 공식 호스트 + 문구 있음 → verified', () => {
    const r = gradeField(hours(OFFICIAL, '관람시간 09:00~22:00'), pages, 'gj-daereungwon');
    expect(r.dropped).toBe(false);
    expect(r.value).toEqual({
      value: '09:00~22:00',
      status: 'verified',
      sourceUrl: OFFICIAL,
      quote: '관람시간 09:00~22:00',
      checkedAt: '2026-12-05T09:00:00+09:00',
    });
  });

  it('② 블로그 + 문구 있음 → partial', () => {
    const r = gradeField(hours(BLOG, '관람시간 09:00~22:00'), pages, 'gj-daereungwon');
    expect(r.value?.status).toBe('partial');
    expect(r.value?.sourceUrl).toBe(BLOG);
  });

  it('③ 문구 없음 → unverified', () => {
    const r = gradeField(hours(OFFICIAL, '관람시간 09:00~18:00'), pages, 'gj-daereungwon');
    expect(r.value?.status).toBe('unverified');
    expect(r.value?.value).toBe('09:00~22:00');
    // 근거가 없는 값에는 출처와 문구를 붙이지 않는다
    expect(r.value?.sourceUrl).toBeNull();
    expect(r.value?.quote).toBeNull();
    expect(r.dropped).toBe(false);
  });

  it('③ 빈 문구도 unverified', () => {
    const r = gradeField(hours(OFFICIAL, '  \n'), pages, 'gj-daereungwon');
    expect(r.value?.status).toBe('unverified');
  });

  it('④ 연 적 없는 주소 → unverified, droppedFindings에 센다', () => {
    const r = gradeField(hours('https://www.gyeongju.go.kr/other', '관람시간 09:00~22:00'), pages, 'gj-daereungwon');
    expect(r.value?.status).toBe('unverified');
    expect(r.value?.value).toBe('09:00~22:00');
    expect(r.value?.sourceUrl).toBeNull();
    expect(r.dropped).toBe(true);
  });

  it('⑤ 광고 페이지 → 근거에서 빠짐', () => {
    const r = gradeField(hours(AD_BLOG, '관람시간 09:00~23:00', '09:00~23:00'), pages, 'gj-daereungwon');
    expect(r.value).toBeNull();
    expect(r.sponsored).toBe(true);
  });

  it('⑦ Claude가 상태와 출처 종류를 넣어 보내도 무시', () => {
    const sneaky = {
      ...hours(BLOG, '관람시간 09:00~22:00'),
      status: 'verified',
      sourceKind: 'official',
    } as Finding;
    const r = gradeField(sneaky, pages, 'gj-daereungwon');
    expect(r.value?.status).toBe('partial');
    expect(r.value).not.toHaveProperty('sourceKind');

    const noQuote = { ...hours(OFFICIAL, '없는 문구'), status: 'verified' } as Finding;
    expect(gradeField(noQuote, pages, 'gj-daereungwon').value?.status).toBe('unverified');
  });

  it('공식처럼 보이는 가짜 호스트는 extraHosts를 줄 때만 verified', () => {
    const f = hours(FAKE_OFFICIAL, '관람시간 09:00~22:00');
    expect(gradeField(f, pages, 'gj-daereungwon').value?.status).toBe('partial');
    expect(
      gradeField(f, pages, 'gj-daereungwon', { extraHosts: ['tour.gyeongju.go.kr.test'] }).value?.status,
    ).toBe('verified');
  });
});

describe('gradeReport', () => {
  it('⑥ 값이 다른 두 근거 → 대표는 partial, 다른 값은 disagreeing', () => {
    const extra = new Map(pages);
    const other = 'https://blog.example.com/3';
    extra.set(other, page(other, '관람시간 09:00~21:00'));
    const r = gradeReport(
      {
        findings: [hours(OFFICIAL, '관람시간 09:00~22:00'), hours(other, '관람시간 09:00~21:00', '09:00~21:00')],
        notFound: [],
      },
      extra,
      'gj-daereungwon',
    );
    const h = r.fields.hours!;
    expect(h.value).toBe('09:00~22:00');
    expect(h.status).toBe('partial');
    expect(h.sourceUrl).toBe(OFFICIAL);
    expect(h.disagreeing).toHaveLength(1);
    expect(h.disagreeing![0]!.value).toBe('09:00~21:00');
    expect(h.disagreeing![0]!.status).toBe('partial');
  });

  it('같은 값의 근거가 여럿이면 가장 높은 것을 대표로, 나머지를 more에', () => {
    const r = gradeReport(
      { findings: [hours(BLOG, '관람시간 09:00~22:00'), hours(OFFICIAL, '관람시간 09:00~22:00')], notFound: [] },
      pages,
      'gj-daereungwon',
    );
    const h = r.fields.hours!;
    expect(h.status).toBe('verified');
    expect(h.sourceUrl).toBe(OFFICIAL);
    expect(h.disagreeing).toBeUndefined();
    expect(h.more).toEqual([
      { sourceUrl: BLOG, quote: '관람시간 09:00~22:00', checkedAt: '2026-12-05T09:00:00+09:00' },
    ]);
  });

  it('값 비교는 JSON 모양으로 한다', () => {
    const v = { hours: [{ days: [6], open: '09:00', close: '22:00' }], text: '09:00~22:00' };
    const r = gradeReport(
      {
        findings: [
          hours(OFFICIAL, '관람시간 09:00~22:00', v),
          hours(BLOG, '관람시간 09:00~22:00', JSON.parse(JSON.stringify(v))),
        ],
        notFound: [],
      },
      pages,
      'gj-daereungwon',
    );
    expect(r.fields.hours!.status).toBe('verified');
    expect(r.fields.hours!.disagreeing).toBeUndefined();
  });

  it('⑤ 광고 페이지의 다른 값은 disagreeing에도 들어가지 않는다', () => {
    const r = gradeReport(
      {
        findings: [hours(OFFICIAL, '관람시간 09:00~22:00'), hours(AD_BLOG, '관람시간 09:00~23:00', '09:00~23:00')],
        notFound: [],
      },
      pages,
      'gj-daereungwon',
    );
    expect(r.fields.hours!.status).toBe('verified');
    expect(r.fields.hours!.disagreeing).toBeUndefined();
    expect(r.sponsoredFindings).toBe(1);
  });

  it('광고 페이지 근거뿐이면 그 필드는 비고, 연 적 없는 주소는 droppedFindings로 센다', () => {
    const r = gradeReport(
      {
        findings: [
          hours(AD_BLOG, '관람시간 09:00~23:00', '09:00~23:00'),
          { field: 'parking', value: '무료', sourceUrl: 'https://never.opened.test/', quote: '주차 무료' },
        ],
        notFound: ['오늘 혼잡도'],
      },
      pages,
      'gj-daereungwon',
    );
    expect(r.fields.hours).toBeUndefined();
    expect(r.fields.parking!.status).toBe('unverified');
    expect(r.droppedFindings).toBe(1);
    expect(r.notFound).toEqual(['오늘 혼잡도']);
  });

  it('⑦ 보고 전체에 상태를 넣어 보내도 서버가 다시 매긴다', () => {
    const report = {
      findings: [{ ...hours(BLOG, '관람시간 09:00~22:00'), status: 'verified' }],
      notFound: [],
    } as unknown as AgentReport;
    expect(gradeReport(report, pages, 'gj-daereungwon').fields.hours!.status).toBe('partial');
  });
});

// 검수 지적(WT01~WT12): 공식 페이지에 있는 문구라도 값을 받쳐야 확인됨이다.
describe('gradeField: 문구가 값을 받치는가', () => {
  const GOV = 'https://www.gyeongju.go.kr/tour/support';
  const support = new Map<string, PageRecord>([
    [
      GOV,
      page(
        GOV,
        [
          '대릉원 안내',
          '주소 경상북도 경주시 황남동 31-1',
          '관람시간 09:00~22:00',
          '대릉원은 매주 월요일 휴관',
          '주차요금 승용차 2,000원',
          '주차장에서 걸어서 5분',
          '사전 예약 필수입니다',
          '평일 오전은 한산하고 주말 오후는 붐빈다',
          '운영 9시~18시',
          '휴무일 휴무일 없음',
        ].join('\n'),
      ),
    ],
  ]);
  const f = (field: Finding['field'], value: unknown, quote: string): Finding => ({ field, value, sourceUrl: GOV, quote });
  const status = (x: Finding) => gradeField(x, support, null).value?.status;

  it('⑧ 공식 페이지의 문구라도 값의 시간이 문구에 없으면 unverified', () => {
    expect(status(f('hours', '10:00~18:00', '관람시간 09:00~22:00'))).toBe('unverified');
    const v = { hours: [{ days: [6], open: '10:00', close: '22:00' }], text: '10:00~22:00' };
    expect(status(f('hours', v, '관람시간 09:00~22:00'))).toBe('unverified');
    // 받치지 않는 값에는 출처와 문구를 붙이지 않는다
    expect(gradeField(f('hours', '10:00~18:00', '관람시간 09:00~22:00'), support, null).value?.sourceUrl).toBeNull();
  });

  it('⑧ 값의 시간이 모두 문구에 있으면 verified. "9시" 꼴도 받는다', () => {
    const v = { hours: [{ days: [6], open: '09:00', close: '22:00' }], text: '09:00~22:00' };
    expect(status(f('hours', v, '관람시간 09:00~22:00'))).toBe('verified');
    expect(status(f('hours', '09:00~18:00', '운영 9시~18시'))).toBe('verified');
  });

  it('⑧ 숫자가 문구에 없으면 unverified, 있으면 그 칸의 상한까지', () => {
    expect(status(f('parking', '승용차 3,000원', '주차요금 승용차 2,000원'))).toBe('unverified');
    // 주차는 글로 적는 칸이라 공식이어도 일부 확인까지
    expect(status(f('parking', '승용차 2000원', '주차요금 승용차 2,000원'))).toBe('partial');
    expect(status(f('travel', { minutes: 7, meters: null, mode: 'walk' }, '주차장에서 걸어서 5분'))).toBe('unverified');
    expect(status(f('travel', { minutes: 5, meters: null, mode: 'walk' }, '주차장에서 걸어서 5분'))).toBe('verified');
  });

  it('⑧ 주소는 시·도를 뗀 주소 알맹이가 문구에 있어야 한다', () => {
    expect(status(f('address', '경북 경주시 황남동 31-1', '주소 경상북도 경주시 황남동 31-1'))).toBe('verified');
    expect(status(f('address', '경북 경주시 황남동 99', '주소 경상북도 경주시 황남동 31-1'))).toBe('unverified');
    expect(status(f('address', '경주시 노서동 1', '주소 경상북도 경주시 황남동 31-1'))).toBe('unverified');
  });

  it('⑧ 쉬는 요일은 그 요일 이름이 문구에 있어야 한다', () => {
    expect(status(f('closedDays', [1], '대릉원은 매주 월요일 휴관'))).toBe('verified');
    expect(status(f('closedDays', [2], '대릉원은 매주 월요일 휴관'))).toBe('unverified');
  });

  it('⑩ 쉬는 날이 없다는 흔한 말("휴무일 없음")도 빈 목록을 받친다', () => {
    expect(status(f('closedDays', [], '휴무일 휴무일 없음'))).toBe('verified');
    expect(status(f('closedDays', [], '대릉원은 매주 월요일 휴관'))).toBe('unverified');
  });

  it('⑧ 예약은 종류에 맞는 말이 문구에 있어야 한다', () => {
    expect(status(f('booking', { kind: 'required', url: null }, '사전 예약 필수입니다'))).toBe('verified');
    expect(status(f('booking', { kind: 'walk-in', url: null }, '사전 예약 필수입니다'))).toBe('unverified');
  });

  it('⑧ 이름은 그 이름이 문구에 있어야 한다', () => {
    expect(status(f('name', '대릉원', '대릉원 안내 주소 경상북도'))).toBe('verified');
    expect(status(f('name', '첨성대', '대릉원 안내 주소 경상북도'))).toBe('unverified');
  });

  it('⑨ 리뷰 요약 같은 글 칸은 공식 페이지여도 partial까지', () => {
    expect(status(f('reviewSummary', '주말 오후는 붐빈다', '평일 오전은 한산하고 주말 오후는 붐빈다'))).toBe('partial');
    expect(status(f('waiting', '평일 오전 한산', '평일 오전은 한산하고 주말 오후는 붐빈다'))).toBe('partial');
  });

  it('⑨ 공백을 뺀 문구가 8자보다 짧으면 공식 페이지여도 partial까지', () => {
    expect(status(f('name', '대릉원', '대릉원 안내'))).toBe('partial');
  });
});
