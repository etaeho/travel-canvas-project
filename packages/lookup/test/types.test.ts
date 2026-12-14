import { describe, expect, expectTypeOf, it } from 'vitest';
import type { Place } from '@needed/core';
import type {
  AgentReport,
  FieldStatus,
  LookupBatchRequest,
  LookupResult,
  PageRecord,
  StreamEvent,
} from '../src/index';

// 값은 모두 시험용이다. 실제 장소 정보가 아니다.
const daereungwon: LookupResult = {
  lookupId: 'lk-1',
  spaceId: '00000000-0000-4000-8000-000000000001',
  agentId: 'ag-1',
  request: {
    placeId: 'daereungwon',
    place: {
      name: '대릉원',
      category: 'sight',
      city: '경주',
      address: '경북 경주시 황남동',
      lat: 35.838,
      lng: 129.211,
    },
    date: '2026-12-05',
    from: null,
  },
  tasks: ['place', 'booking'],
  fields: {
    hours: {
      value: { hours: [{ days: [0, 1, 2, 3, 4, 5, 6], open: '09:00', close: '22:00' }], text: '09:00~22:00' },
      status: 'verified',
      sourceUrl: 'https://tour.gyeongju.go.kr.test/daereungwon',
      quote: '관람시간 09:00~22:00',
      checkedAt: '2026-12-05T09:00:00+09:00',
    },
    closedDays: {
      value: [],
      status: 'partial',
      sourceUrl: 'https://blog-a.example.test/1',
      quote: '연중무휴',
      checkedAt: '2026-12-05T09:00:00+09:00',
    },
    waiting: 'not-applicable',
    booking: {
      value: { kind: 'walk-in', url: null },
      status: 'unverified',
      sourceUrl: null,
      quote: null,
      checkedAt: null,
    },
  },
  notFound: ['오늘 혼잡도'],
  blockedHosts: [{ host: 'captcha.example.test', label: '가짜 지도', reason: 'captcha' }],
  conflicts: [],
  endedBy: 'reported',
  startedAt: '2026-12-05T09:00:00+09:00',
  finishedAt: '2026-12-05T09:01:00+09:00',
  durationMs: 60_000,
  fromCache: false,
};

describe('lookup 타입', () => {
  it('FieldStatus는 core의 확인 상태와 같다', () => {
    expectTypeOf<FieldStatus>().toEqualTypeOf<Place['verification']['status']>();
  });

  it('LookupResult 예시가 타입에 맞는다', () => {
    expect(daereungwon.fields.waiting).toBe('not-applicable');
  });

  it('AgentReport에는 status 칸이 없다', () => {
    const report: AgentReport = {
      findings: [
        {
          field: 'hours',
          value: '09:00~22:00',
          sourceUrl: 'https://tour.gyeongju.go.kr.test/daereungwon',
          quote: '관람시간 09:00~22:00',
          // @ts-expect-error Claude는 상태를 정하지 못한다
          status: 'verified',
        },
      ],
      notFound: [],
    };
    expect(report.findings).toHaveLength(1);
  });

  it('StreamEvent의 모든 종류를 만들 수 있다', () => {
    const events: StreamEvent[] = [
      { type: 'agent', agentId: 'ag-1', placeName: '대릉원', state: 'queued' },
      { type: 'started', agentId: 'ag-1', lookupId: 'lk-1', deadlineAt: '2026-12-05T09:03:00+09:00' },
      { type: 'progress', event: { agentId: 'ag-1', kind: 'site', label: '가짜 공식 안내', host: 'tour.gyeongju.go.kr.test' } },
      {
        type: 'step',
        step: {
          agentId: 'ag-1',
          seq: 1,
          at: '2026-12-05T09:00:05+09:00',
          action: 'navigate',
          label: '장소 정보 읽기',
          url: 'https://tour.gyeongju.go.kr.test/daereungwon',
          siteLabel: '가짜 공식 안내',
          outcome: 'done',
          shotId: 'shot-1',
        },
      },
      { type: 'result', agentId: 'ag-1', result: daereungwon },
      { type: 'error', code: 'busy', message: '잠시 뒤에 다시 해 주세요' },
      { type: 'batch-done', done: 1, failed: 0, stopped: 0 },
    ];
    expect(events.map((e) => e.type)).toEqual([
      'agent',
      'started',
      'progress',
      'step',
      'result',
      'error',
      'batch-done',
    ]);
  });

  it('장소 하나 알아보기도 LookupBatchRequest 하나로 보낸다', () => {
    const batch: LookupBatchRequest = {
      spaceId: '00000000-0000-4000-8000-000000000001',
      items: [daereungwon.request],
    };
    expect(batch.items).toHaveLength(1);
  });

  it('PageRecord는 서버가 읽은 페이지 글을 담는다', () => {
    const page: PageRecord = {
      url: 'https://blog-ad.example.test/1',
      text: '소정의 원고료를 받아 작성했습니다',
      fetchedAt: '2026-12-05T09:00:10+09:00',
      sponsored: true,
    };
    expect(page.sponsored).toBe(true);
  });
});
