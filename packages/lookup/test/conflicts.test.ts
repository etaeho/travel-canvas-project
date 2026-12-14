import { describe, expect, it } from 'vitest';
import type { Place } from '@needed/core';
import type { FieldStatus, FieldValue, HoursValue, LookupResult } from '../src/index';
import { findConflicts, normalizeAddress } from '../src/index';

// 시험용 박물관. data/ 파일을 읽지 않고 값을 직접 적는다.
const museum: Place = {
  id: 'test-museum',
  name: '시험 박물관',
  category: 'sight',
  lat: null,
  lng: null,
  address: '경상북도 경주시 일정로 186',
  hours: [
    { days: [0, 1, 2, 3, 4, 5], open: '10:00', close: '18:00' },
    { days: [6], open: '09:00', close: '18:00' },
  ],
  closedDays: [],
  stayMinutes: null,
  costPerPerson: 0,
  tags: [],
  elderNote: null,
  verification: {
    status: 'partial',
    checkedAt: '2026-11-28',
    sources: ['https://museum.example.test/info'],
    notes: null,
  },
};

function fv<T>(value: T | null, status: FieldStatus = 'verified'): FieldValue<T> {
  return {
    value,
    status,
    sourceUrl: status === 'unverified' ? null : 'https://museum.example.test/reserve',
    quote: status === 'unverified' ? null : '시험 문구',
    checkedAt: status === 'unverified' ? null : '2026-12-14T21:10:00+09:00',
  };
}

function hoursValue(hours: HoursValue['hours'], text = ''): HoursValue {
  return { hours, text };
}

const sameHours = museum.hours!;

describe('findConflicts', () => {
  it('토요일 09:00~18:00과 09:00~21:00 → hours 충돌 하나', () => {
    const found = fv(
      hoursValue([
        { days: [0, 1, 2, 3, 4, 5], open: '10:00', close: '18:00' },
        { days: [6], open: '09:00', close: '21:00' },
      ]),
    );
    const conflicts = findConflicts(museum, { hours: found });
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toEqual({
      field: 'hours',
      ours: { value: museum.hours, status: 'partial', sources: ['https://museum.example.test/info'] },
      found,
    });
  });

  it('요일 순서나 묶음만 다른 hours → 충돌 아님', () => {
    const reordered = fv(
      hoursValue([
        { days: [6], open: '09:00', close: '18:00' },
        { days: [5, 4, 3], open: '10:00', close: '18:00' },
        { days: [2, 1, 0], open: '10:00', close: '18:00' },
      ]),
    );
    expect(findConflicts(museum, { hours: reordered })).toEqual([]);
  });

  it('휴무일 []과 [1] → closedDays 충돌', () => {
    const conflicts = findConflicts(museum, { closedDays: fv([1]) });
    expect(conflicts.map((c) => c.field)).toEqual(['closedDays']);
    expect(conflicts[0]!.ours.value).toEqual([]);
  });

  it('휴무일 순서만 다르면 충돌 아님', () => {
    const place = { ...museum, closedDays: [1, 2] };
    expect(findConflicts(place, { closedDays: fv([2, 1]) })).toEqual([]);
  });

  it('주소: 공백 차이와 시·도 이름(경상북도/경북) 차이는 충돌 아님', () => {
    expect(findConflicts(museum, { address: fv('경북 경주시 일정로186') })).toEqual([]);
    expect(findConflicts(museum, { address: fv('  경주시   일정로 186 ') })).toEqual([]);
  });

  it('주소: 번지가 다르면 충돌', () => {
    const conflicts = findConflicts(museum, { address: fv('경북 경주시 일정로 200') });
    expect(conflicts.map((c) => c.field)).toEqual(['address']);
  });

  it('찾은 값이 unverified면 충돌로 올리지 않는다', () => {
    const fields: LookupResult['fields'] = {
      hours: fv(hoursValue([{ days: [6], open: '09:00', close: '21:00' }]), 'unverified'),
      closedDays: fv([1], 'unverified'),
      address: fv('서울 종로구 세종대로 1', 'unverified'),
    };
    expect(findConflicts(museum, fields)).toEqual([]);
  });

  it('partial인 찾은 값도 충돌로 올린다', () => {
    expect(findConflicts(museum, { closedDays: fv([1], 'partial') })).toHaveLength(1);
  });

  it('data/의 값이 null이고 찾은 값이 있으면 새 값이다. 충돌 목록에 넣지 않는다', () => {
    const place: Place = { ...museum, hours: null, address: null };
    const fields: LookupResult['fields'] = {
      hours: fv(hoursValue(sameHours)),
      address: fv('경북 경주시 일정로 186'),
    };
    expect(findConflicts(place, fields)).toEqual([]);
  });

  it('찾은 값이 비었거나 필드가 없으면 충돌 아님', () => {
    expect(findConflicts(museum, {})).toEqual([]);
    expect(findConflicts(museum, { hours: fv<HoursValue>(null), closedDays: fv<number[]>(null) })).toEqual([]);
  });

  it('영업시간, 휴무일, 주소 밖의 필드는 비교하지 않는다', () => {
    const fields: LookupResult['fields'] = {
      name: fv('다른 이름'),
      parking: fv('유료'),
      waiting: 'not-applicable',
    };
    expect(findConflicts(museum, fields)).toEqual([]);
  });

  it('세 필드가 모두 다르면 hours, closedDays, address 순서로 셋', () => {
    const fields: LookupResult['fields'] = {
      address: fv('경북 경주시 다른로 1'),
      closedDays: fv([1]),
      hours: fv(hoursValue([{ days: [0, 1, 2, 3, 4, 5, 6], open: '09:00', close: '21:00' }])),
    };
    expect(findConflicts(museum, fields).map((c) => c.field)).toEqual(['hours', 'closedDays', 'address']);
  });
});

describe('normalizeAddress', () => {
  it('앞의 시·도 이름과 공백을 뗀다', () => {
    expect(normalizeAddress('경상북도 경주시 일정로 186')).toBe('경주시일정로186');
    expect(normalizeAddress('경북 경주시 일정로 186')).toBe('경주시일정로186');
    expect(normalizeAddress('경상북도경주시 일정로 186')).toBe('경주시일정로186');
  });

  it('짧은 시·도 이름은 뒤에 공백이 있을 때만 뗀다(광주시와 광주광역시를 섞지 않는다)', () => {
    expect(normalizeAddress('경기 광주시 중앙로 1')).toBe('광주시중앙로1');
    expect(normalizeAddress('광주시 중앙로 1')).toBe('광주시중앙로1');
  });
});
