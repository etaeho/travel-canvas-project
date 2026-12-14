import { describe, expect, it } from 'vitest';
import type { FieldValue, LookupResult } from '@needed/lookup';
import { durationLabel, fieldRows, kstShort, kstTime, remainingLabel, resultHeadline } from './format';
import { fromPlace, lookupRequest } from './request';
import { PLACES } from '../data';

const AT = '2026-12-14T21:10:05+09:00';
const fv = <T>(value: T, status: FieldValue<T>['status'] = 'verified', url = 'https://www.gyeongju.go.kr/tour/1'): FieldValue<T> => ({
  value,
  status,
  sourceUrl: status === 'unverified' ? null : url,
  quote: status === 'unverified' ? null : '문구',
  checkedAt: status === 'unverified' ? null : AT,
});

function result(over: Partial<LookupResult> = {}): LookupResult {
  return {
    lookupId: 'l1',
    spaceId: 's',
    agentId: 'a1',
    request: {
      placeId: 'gj-daereungwon',
      place: { name: '대릉원', category: 'sight', city: '경주', address: null, lat: null, lng: null },
      date: '2026-12-05',
      from: null,
    },
    tasks: ['place', 'reviews', 'booking'],
    fields: {},
    notFound: [],
    blockedHosts: [],
    conflicts: [],
    endedBy: 'reported',
    startedAt: '2026-12-14T21:08:25+09:00',
    finishedAt: AT,
    durationMs: 100_000,
    fromCache: false,
    ...over,
  };
}

const FULL = result({
  fields: {
    // 일부러 표와 다른 차례로 넣는다
    booking: fv({ kind: 'required' as const, url: 'https://book.example.test/a' }),
    waiting: fv('주말 저녁 30분 안팎', 'partial', 'https://blog.naver.com/x/1'),
    reviewSummary: {
      ...fv('저녁 조명이 예쁨, 주말 오후 붐빔', 'partial', 'https://blog.naver.com/x/1'),
      more: [{ sourceUrl: 'https://tistory.com/y', quote: 'q', checkedAt: AT }],
    },
    travel: { ...fv({ minutes: 12, meters: 4100, mode: 'car' as const, source: 'kakao-mobility' as const }, 'unverified') },
    parking: fv('대릉원 공영주차장, 소형 2,000원', 'partial', 'https://map.kakao.com/p'),
    address: fv('경상북도 경주시 계림로 14'),
    closedDays: fv([1]),
    hours: fv({ hours: [{ days: [0, 1, 2, 3, 4, 5, 6], open: '09:00', close: '22:00' }], text: '09:00~22:00' }),
    name: fv('대릉원'),
  },
  notFound: ['오늘 혼잡도', '주차 요금'],
  blockedHosts: [{ host: 'map.naver.com', label: '네이버 지도', reason: 'captcha' }],
});

describe('결과 카드의 줄', () => {
  it('① 줄 순서는 03의 3절 표를 따른다', () => {
    expect(fieldRows(FULL).map((r) => r.label)).toEqual([
      '이름',
      '영업시간',
      '휴무일',
      '주소',
      '주차',
      '앞 장소에서',
      '후기 요지',
      '웨이팅',
      '예약',
      '못 찾은 것',
      '막혀서 못 본 곳',
      '알아본 시각',
    ]);
  });

  it('값을 사람이 읽는 말로 적는다', () => {
    const rows = Object.fromEntries(fieldRows(FULL).map((r) => [r.label, r]));
    expect(rows['영업시간']!.value).toBe('09:00~22:00');
    expect(rows['영업시간']!.checkedAt).toBe('12-14 21:10');
    expect(rows['휴무일']!.value).toBe('매주 월요일');
    expect(rows['앞 장소에서']!.value).toBe('차로 12분, 4.1km');
    expect(rows['앞 장소에서']!.sources).toEqual([{ url: null, label: '카카오모빌리티' }]);
    expect(rows['후기 요지']!.value).toBe('"저녁 조명이 예쁨, 주말 오후 붐빔"');
    expect(rows['후기 요지']!.sources.map((s) => s.label)).toEqual(['blog.naver.com', 'tistory.com']);
    expect(rows['예약']!.value).toBe('예약 필수');
    expect(rows['예약']!.link).toEqual({ url: 'https://book.example.test/a', label: '예약 페이지 열기' });
    expect(rows['알아본 시각']!.value).toBe('12-14 21:10 · 1분 40초 걸림');
  });

  it('값마다 확인 상태와 출처가 붙는다(C2)', () => {
    for (const row of fieldRows(FULL).filter((r) => r.kind === 'field')) {
      expect(row.badge, row.label).not.toBeNull();
      expect(row.sources.length, row.label).toBeGreaterThan(0);
    }
  });

  it('하지 않은 일은 줄을 만들지 않는다', () => {
    const rows = fieldRows(result({ fields: { name: fv('대릉원') } }));
    expect(rows.map((r) => r.label)).toEqual(['이름', '알아본 시각']);
  });

  it('② not-applicable → "해당 없음". 상태와 출처를 붙이지 않는다', () => {
    const row = fieldRows(result({ fields: { waiting: 'not-applicable' } })).find((r) => r.label === '웨이팅')!;
    expect(row.value).toBe('해당 없음');
    expect(row.kind).toBe('na');
    expect(row.badge).toBeNull();
    expect(row.sources).toEqual([]);
  });

  it('③ unverified → "확인 전". 확인됨으로 보이지 않는다(C8)', () => {
    const rows = fieldRows(result({ fields: { hours: fv({ hours: [], text: '10:00~18:00' }, 'unverified'), parking: fv('있음', 'partial') } }));
    expect(rows[0]!.badge).toEqual({ label: '확인 전', tone: 'idle' });
    expect(rows[0]!.sources).toEqual([{ url: null, label: '출처 없음' }]);
    expect(rows[1]!.badge?.label).toBe('일부 확인');
    // 서버가 모르는 상태를 보내도 확인됨이 아니다
    const odd = fieldRows(result({ fields: { parking: { ...fv('있음'), status: 'odd' as never } } }));
    expect(odd[0]!.badge?.label).toBe('확인 전');
  });

  it('④ "못 찾은 것", "막혀서 못 본 곳"', () => {
    const rows = fieldRows(FULL);
    expect(rows.find((r) => r.label === '못 찾은 것')!.value).toBe('오늘 혼잡도, 주차 요금');
    expect(rows.find((r) => r.label === '막혀서 못 본 곳')!.value).toBe('네이버 지도');
    // 없으면 줄도 없다
    expect(fieldRows(result()).some((r) => r.label === '못 찾은 것' || r.label === '막혀서 못 본 곳')).toBe(false);
  });

  it('찾은 값이 null이면 "찾지 못함"', () => {
    const row = fieldRows(result({ fields: { address: fv<string>(null as never, 'unverified') } }))[0]!;
    expect(row.value).toBe('찾지 못함');
  });

  it('휴무일 없음, 여러 날, 예약 없이 입장, 걷기', () => {
    const rows = fieldRows(
      result({
        fields: {
          closedDays: fv([]),
          booking: fv({ kind: 'walk-in' as const, url: null }),
          travel: fv({ minutes: 7, meters: 450, mode: 'walk' as const, source: 'browser' as const }, 'partial', 'https://map.kakao.com/r'),
        },
      }),
    );
    expect(rows.map((r) => r.value)).toEqual(['없음', '걸어서 7분, 450m', '예약 없이 입장', expect.any(String)]);
    expect(rows[2]!.link).toBeUndefined();
    expect(fieldRows(result({ fields: { closedDays: fv([2, 1]) } }))[0]!.value).toBe('매주 월·화요일');
  });

  it('숙소는 영업시간 대신 체크인·체크아웃', () => {
    const stay = result({
      request: { ...FULL.request, place: { ...FULL.request.place, category: 'stay' } },
      fields: { hours: fv({ hours: [], text: '15:00~11:00' }) },
    });
    expect(fieldRows(stay)[0]!.label).toBe('체크인·체크아웃');
  });

  it('짧은 보관에서 꺼낸 결과는 "…에 알아본 결과"(S9)', () => {
    const row = fieldRows(result({ fromCache: true })).at(-1)!;
    expect(row.value).toBe('12-14 21:10에 알아본 결과');
  });
});

describe('카드 첫 줄', () => {
  const some = { name: fv('대릉원') };
  it('끝난 이유마다 03의 문구', () => {
    expect(resultHeadline(result({ fields: some }))).toBeNull();
    expect(resultHeadline(result({ fields: some, endedBy: 'time-limit' }))).toBe('시간이 다 되어 찾은 것까지만 보여 드립니다');
    expect(resultHeadline(result({ fields: some, endedBy: 'action-limit' }))).toBe('시간이 다 되어 찾은 것까지만 보여 드립니다');
    expect(resultHeadline(result({ fields: some, endedBy: 'cancelled' }))).toBe('멈췄습니다');
    expect(resultHeadline(result({ fields: some, endedBy: 'refused' }))).toBe('이 장소는 AI가 알아보지 못했습니다');
  });
  it('찾은 값이 하나도 없으면 "찾은 것이 없습니다"(S4). 해당 없음은 찾은 값이 아니다', () => {
    expect(resultHeadline(result({ fields: { waiting: 'not-applicable' }, endedBy: 'all-blocked' }))).toBe('찾은 것이 없습니다');
    expect(resultHeadline(result({ fields: { address: fv<string>(null as never, 'unverified') } }))).toBe('찾은 것이 없습니다');
    expect(resultHeadline(result({ endedBy: 'error' }))).toBe('찾은 것이 없습니다');
  });
});

describe('시각과 시간', () => {
  it('한국 시간 MM-DD HH:MM', () => {
    expect(kstShort('2026-12-14T21:10:05+09:00')).toBe('12-14 21:10');
    expect(kstShort('2026-12-14T15:00:00Z')).toBe('12-15 00:00');
    expect(kstShort('엉뚱')).toBe('엉뚱');
    expect(kstTime('2026-12-14T21:10:02+09:00')).toBe('21:10:02');
    expect(kstTime('2026-12-14T12:10:02Z')).toBe('21:10:02');
  });
  it('걸린 시간과 남은 시간', () => {
    expect(durationLabel(100_000)).toBe('1분 40초');
    expect(durationLabel(40_000)).toBe('40초');
    expect(durationLabel(120_000)).toBe('2분');
    expect(remainingLabel(130_400)).toBe('남은 시간 2분 11초');
    expect(remainingLabel(-5)).toBe('남은 시간 0초');
  });
});

describe('요청 만들기', () => {
  const museum = PLACES.find((p) => p.id === 'gj-national-museum')!;
  const tomb = PLACES.find((p) => p.id === 'gj-cheomseongdae')!;
  it('장소, 날짜, 앞 장소를 담는다. 할 일은 서버가 정한다', () => {
    const req = lookupRequest(museum, '경주', '2026-12-06', fromPlace(tomb, tomb.name, 'walk'));
    expect(req).toEqual({
      placeId: 'gj-national-museum',
      place: { name: '국립경주박물관', category: 'sight', city: '경주', address: museum.address, lat: museum.lat, lng: museum.lng },
      date: '2026-12-06',
      from: { name: '첨성대', lat: tomb.lat, lng: tomb.lng, mode: 'walk' },
    });
    expect('tasks' in req).toBe(false);
  });
  it('데이터에 없는 앞 장소는 좌표 없이 이름만', () => {
    expect(fromPlace(undefined, '어딘가', 'car')).toEqual({ name: '어딘가', lat: null, lng: null, mode: 'car' });
  });
});
