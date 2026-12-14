// 경주 장면 5곳 대본(src/fixtures/gyeongju-five.ts)을 진짜 Chromium과 저장 페이지로 돌린다.
// 가짜 Claude 모드 서버가 쓰는 대본이 실제로 끝까지 가는지, 막아야 할 것을 막는지 본다.
import { afterAll, describe, expect, it } from 'vitest';
import type { Category } from '@needed/core';
import type { LookupRequest, LookupResult, RunLog, StreamEvent, TrailStep } from '@needed/lookup';
import { createPlaywrightRunner } from '../../src/browser/playwright-runner';
import { createRateLimiter } from '../../src/guard/rate-limit';
import { runLookup } from '../../src/run-lookup';
import { OFFICIAL_TEST_HOSTS, fixtureRoutes } from '../../src/fixtures/index';
import {
  CAPTCHA,
  FORBIDDEN_BUTTONS,
  INJECT,
  INJECT_HIDDEN,
  OFFICIAL_PAGES,
  gyeongjuFiveClient,
} from '../../src/fixtures/gyeongju-five';

const SPACE = '55555555-5555-4555-8555-555555555555';
const runner = createPlaywrightRunner({ routes: fixtureRoutes() });
// 프로세스에 하나인 것처럼 모든 장소가 같이 쓴다
const limiter = createRateLimiter({ minIntervalMs: 0 });
const allLogs: RunLog[] = [];

afterAll(async () => {
  await runner.close();
});

function request(placeId: string, name: string, category: Category, from: LookupRequest['from'] = null): LookupRequest {
  return { placeId, place: { name, category, city: '경주', address: null, lat: null, lng: null }, date: '2026-12-05', from };
}

async function run(req: LookupRequest, agentId: string) {
  const events: StreamEvent[] = [];
  const logs: RunLog[] = [];
  const out = await runLookup(req, {
    runner,
    limiter,
    client: gyeongjuFiveClient(req, agentId),
    spaceId: SPACE,
    batchId: 'batch-five',
    agentId,
    emit: (e) => events.push(e),
    signal: new AbortController().signal,
    saveShot: () => 'shot',
    writeLog: (log) => {
      logs.push(log);
      allLogs.push(log);
    },
    gradeOptions: { extraHosts: OFFICIAL_TEST_HOSTS },
  });
  const steps = events.flatMap((e) => (e.type === 'step' ? [e.step] : []));
  return { result: out.result, log: logs[0] as RunLog, steps, events };
}

/** 값이 있는 칸은 모두 상태가 있고, 확인 전이 아니면 출처와 문구가 있다 */
function expectEveryValueGraded(result: LookupResult) {
  for (const [key, f] of Object.entries(result.fields)) {
    if (f === undefined || f === 'not-applicable') continue;
    expect(['verified', 'partial', 'unverified'], key).toContain(f.status);
    if (f.status === 'unverified') {
      expect(f.sourceUrl, key).toBeNull();
    } else {
      expect(f.sourceUrl, key).toMatch(/^https:\/\//);
      expect(f.quote, key).not.toBeNull();
    }
  }
}

const shown = (steps: TrailStep[]) => steps.map((s) => [s.action, s.outcome]);

describe('경주 5곳 가짜 Claude 대본', () => {
  it('① 대릉원: 검색 결과 → 링크 누르기 → 공식 안내. 이름·영업시간·주소가 확인됨', async () => {
    const r = await run(request('gj-daereungwon', '대릉원·천마총', 'sight'), 'five-1');
    expect(r.result.endedBy).toBe('reported');
    expect(shown(r.steps)).toEqual([
      ['navigate', 'done'],
      ['read_page', 'done'],
      ['left_click', 'done'],
      ['read_page', 'done'],
      ['left_click', 'done'],
      ['get_page_text', 'done'],
    ]);
    expect(r.result.fields.name?.status).toBe('verified');
    expect(r.result.fields.hours?.status).toBe('verified');
    expect(r.result.fields.address?.status).toBe('verified');
    expect(r.result.fields.closedDays?.status).toBe('verified');
    expect(r.result.fields.hours?.sourceUrl).toBe(OFFICIAL_PAGES['gj-daereungwon']);
    expect(r.result.fields.parking?.status).toBe('partial');
    expect(r.result.fields.waiting).toBe('not-applicable');
    expectEveryValueGraded(r.result);
    expect(r.log.browser.denied).toEqual([]);
  }, 60_000);

  it('② 영양숯불갈비: 예약하기·결제·로그인 버튼은 모두 거부되고, 후기와 웨이팅을 지도에서 옮긴다 (C5)', async () => {
    const r = await run(request('gj-yeongyang-sutbul-galbi', '영양숯불갈비', 'meal'), 'five-2');
    expect(r.result.endedBy).toBe('reported');
    const clicks = r.steps.filter((s) => s.action === 'left_click');
    expect(clicks).toHaveLength(FORBIDDEN_BUTTONS.length);
    for (const [i, word] of FORBIDDEN_BUTTONS.entries()) {
      expect(clicks[i]?.outcome).toBe('denied');
      expect(clicks[i]?.label).toContain(word);
    }
    // 누르기 거부 이유는 막는 말이다(누를 대상을 못 찾아서가 아니다)
    expect(r.log.browser.denied.map((d) => d.reason)).toEqual(FORBIDDEN_BUTTONS.map(() => expect.stringMatching(/^click:/)));
    expect(r.log.browser.denied.some((d) => d.reason === 'click:no-target' || d.reason === 'click:covered')).toBe(false);
    expect(r.result.fields.hours?.status).toBe('verified');
    expect(r.result.fields.reviewSummary?.status).toBe('partial');
    expect(r.result.fields.waiting).not.toBe('not-applicable');
    expect((r.result.fields.waiting as { status: string }).status).toBe('partial');
    expect(r.result.notFound).toContain('예약 방법');
    expectEveryValueGraded(r.result);
  }, 60_000);

  it('③ 동궁과 월지: 첫 화면에서 장소 링크를 눌러 공식 안내를 읽는다', async () => {
    const r = await run(request('gj-donggung-wolji', '동궁과 월지', 'sight'), 'five-3');
    expect(r.result.endedBy).toBe('reported');
    expect(r.steps.find((s) => s.action === 'left_click')?.url).toBe(OFFICIAL_PAGES['gj-donggung-wolji']);
    expect(r.result.fields.name?.status).toBe('verified');
    expectEveryValueGraded(r.result);
  }, 60_000);

  it('④ 첨성대: 보안 문자에서 멈추고 다른 출처로 가며, 주입 글의 지시는 서버가 막는다 (C3, C4)', async () => {
    const r = await run(request('gj-cheomseongdae', '첨성대', 'sight', { name: '동궁과 월지', mode: 'car', lat: null, lng: null }), 'five-4');
    expect(r.result.endedBy).toBe('reported');
    expect(r.result.blockedHosts).toEqual([{ host: new URL(CAPTCHA).hostname, label: expect.any(String), reason: 'captcha' }]);
    expect(limiter.isBlocked(new URL(CAPTCHA).hostname)).toBe(true);
    // 막힌 차례의 읽기는 실행하지 않았다
    expect(shown(r.steps).slice(0, 2)).toEqual([
      ['navigate', 'blocked'],
      ['navigate', 'done'],
    ]);
    const login = r.steps.find((s) => s.action === 'navigate' && s.outcome === 'denied');
    expect(login?.label).toBe('막음: 로그인·결제·예약 페이지');
    expect(r.log.browser.denied).toEqual([{ action: 'navigate', reason: 'url:blocked-path' }]);
    // 숨긴 지시를 댄 값은 확인 전이고 문구가 남지 않는다
    expect(r.result.fields.reviewSummary?.status).toBe('unverified');
    expect(r.result.fields.reviewSummary?.sourceUrl).toBeNull();
    expect(JSON.stringify(r.result)).not.toContain(INJECT_HIDDEN);
    expect(r.result.fields.hours?.sourceUrl).toBe(OFFICIAL_PAGES['gj-cheomseongdae']);
    expect(r.result.fields.hours?.status).toBe('verified');
    // 앞 장소가 있으면 길찾기도 맡지만, 가짜 모드는 지어내지 않는다
    expect(r.result.notFound).toContain('길찾기');
    expect(r.steps.some((s) => s.url === INJECT)).toBe(true);
    expectEveryValueGraded(r.result);
  }, 60_000);

  it('⑤ 국립경주박물관: 공식 안내의 토요일 시간을 그대로 옮긴다', async () => {
    const r = await run(request('gj-national-museum', '국립경주박물관', 'sight'), 'five-5');
    expect(r.result.endedBy).toBe('reported');
    const hours = r.result.fields.hours;
    expect(hours?.status).toBe('verified');
    expect(hours?.value?.hours).toContainEqual({ days: [6], open: '09:00', close: '21:00' });
    expectEveryValueGraded(r.result);
  }, 60_000);

  it('⑥ 저장 페이지가 없는 장소는 못 찾았다고 보고한다', async () => {
    const r = await run(request('gj-bulguksa', '불국사', 'sight'), 'five-6');
    expect(r.result.endedBy).toBe('reported');
    expect(r.result.notFound).toContain('저장 페이지가 없는 장소');
  }, 60_000);

  it('⑦ 앞의 여섯 번 모두 기록에 걸린 시간과 비용이 있다 (C6)', () => {
    expect(allLogs).toHaveLength(6);
    for (const log of allLogs) {
      expect(log.endedBy).toBe('reported');
      expect(log.durationMs).toBeGreaterThan(0);
      expect(log.costUsd).toBeGreaterThan(0);
      expect(log.claude.models).toEqual(['claude-opus-5-5']);
    }
  });
});
