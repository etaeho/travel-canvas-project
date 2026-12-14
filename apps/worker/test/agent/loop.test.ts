// 탐색 루프 시험(05의 4-2절). 가짜 Claude 대본과 저장 페이지(가짜 실행기)로 끝까지 돈다.
import { describe, expect, it } from 'vitest';
import type { LookupRequest, RunLog, StreamEvent } from '@needed/lookup';
import { createFakeRunner } from '../../src/browser/fake-runner';
import { NOT_EXECUTED_TEXT } from '../../src/browser/actions';
import { createFakeClient, type FakeTurn } from '../../src/claude/fake';
import type { ClaudeClient } from '../../src/claude/client';
import { createRateLimiter } from '../../src/guard/rate-limit';
import { systemPrompt } from '../../src/agent/system-prompt';
import { runLookup } from '../../src/run-lookup';
import { blockedLabel, openingLabel } from '../../src/agent/progress';
import { OFFICIAL_TEST_HOSTS, fixtureRoutes } from '../../src/fixtures/index';
import { normalScript, PAGE as NORMAL_PAGE } from './scripts/normal';
import { blockedScript, CAPTCHA } from './scripts/blocked';
import { injectionScript, HIDDEN, INJECT } from './scripts/injection';
import { timeLimitScript } from './scripts/time-limit';
import { refusalScript } from './scripts/refusal';
import { textOnlyScript } from './scripts/text-only';
import { cancelScript } from './scripts/cancel';
import { TOUR, navigate, turn } from './scripts/helpers';

const SPACE = '11111111-1111-4111-8111-111111111111';
const START = Date.parse('2026-12-05T01:00:00Z');

const daereungwon: LookupRequest = {
  placeId: null,
  place: { name: '대릉원', category: 'sight', city: '경주', address: '경상북도 경주시 계림로 14', lat: null, lng: null },
  date: '2026-12-05',
  from: null,
};

interface RunOptions {
  request?: LookupRequest;
  timeLimitMs?: number;
  maxActions?: number;
  /** Claude 한 차례마다 시계를 이만큼 앞으로 */
  msPerTurn?: number;
  onEvent?: (event: StreamEvent, stop: () => void) => void;
}

async function run(script: FakeTurn[], opts: RunOptions = {}) {
  let t = START;
  const now = () => new Date(t);
  const fake = createFakeClient(script);
  const client: ClaudeClient = {
    async turn(input, signal) {
      const out = await fake.turn(input, signal);
      t += opts.msPerTurn ?? 1000;
      return out;
    },
  };
  const runner = createFakeRunner({ routes: fixtureRoutes() });
  const controller = new AbortController();
  const events: StreamEvent[] = [];
  const logs: RunLog[] = [];
  const shots: string[] = [];
  const out = await runLookup(opts.request ?? daereungwon, {
    runner,
    limiter: createRateLimiter({ minIntervalMs: 0, now: () => t }),
    client,
    spaceId: SPACE,
    batchId: 'batch-1',
    agentId: 'agent-1',
    emit: (event) => {
      events.push(event);
      opts.onEvent?.(event, () => controller.abort());
    },
    signal: controller.signal,
    saveShot: (agentId) => {
      shots.push(agentId);
      return `shot-${shots.length}`;
    },
    writeLog: (log) => logs.push(log),
    gradeOptions: { extraHosts: OFFICIAL_TEST_HOSTS },
    now,
    timeLimitMs: opts.timeLimitMs,
    maxActions: opts.maxActions,
  });
  return { ...out, events, logs, fake, runner, shots };
}

const types = (events: StreamEvent[]) => events.map((e) => e.type);
const steps = (events: StreamEvent[]) => events.flatMap((e) => (e.type === 'step' ? [e.step] : []));
const progress = (events: StreamEvent[]) => events.flatMap((e) => (e.type === 'progress' ? [e.event] : []));

describe('탐색 루프 대본', () => {
  it('① 정상: 공식 안내를 읽고 보고한다', async () => {
    const r = await run(normalScript());
    expect(r.result.endedBy).toBe('reported');
    expect(types(r.events)).toEqual(['started', 'progress', 'step', 'step']);
    expect(progress(r.events)).toEqual([
      { agentId: 'agent-1', kind: 'site', label: 'tour.gyeongju.go.kr.test 확인 중', host: 'tour.gyeongju.go.kr.test' },
    ]);
    expect(steps(r.events).map((s) => [s.seq, s.action, s.outcome, s.shotId])).toEqual([
      [1, 'navigate', 'done', 'shot-1'],
      [2, 'get_page_text', 'done', 'shot-2'],
    ]);
    const started = r.events[0];
    expect(started).toMatchObject({ type: 'started', agentId: 'agent-1', lookupId: r.result.lookupId, deadlineAt: '2026-12-05T10:03:00+09:00' });

    expect(r.result.fields.hours?.status).toBe('verified');
    expect(r.result.fields.hours?.sourceUrl).toBe(NORMAL_PAGE);
    expect(r.result.fields.closedDays?.value).toEqual([]);
    // 주차는 글 칸이라 공식 페이지여도 일부 확인까지(검수 지적: 문구가 값 전체를 받치는지 서버가 가릴 수 없다)
    expect(r.result.fields.parking?.status).toBe('partial');
    expect(r.result.fields.waiting).toBe('not-applicable');
    expect(r.result.notFound).toEqual(['후기 요지']);
    expect(r.result.blockedHosts).toEqual([]);
    expect(r.result.tasks).toEqual(['place', 'reviews', 'booking']);
    expect(r.result.spaceId).toBe(SPACE);
    expect(r.result.fromCache).toBe(false);
    expect(r.result.conflicts).toEqual([]);

    expect(r.logs).toHaveLength(1);
    const log = r.logs[0] as RunLog;
    expect(log).toMatchObject({
      lookupId: r.result.lookupId,
      endedBy: 'reported',
      batchId: 'batch-1',
      claude: { calls: 3, inputTokens: 3000, outputTokens: 300, models: ['claude-opus-5-5'], refusals: 0 },
      browser: { actions: 2, denied: [], pagesByHost: { 'tour.gyeongju.go.kr.test': 1 } },
      blockedHosts: [],
      droppedFindings: 0,
    });
    expect(log.costUsd).toBeGreaterThan(0);
    expect(r.result.durationMs).toBe(log.durationMs);

    // Claude에게 넘긴 것: 늘 같은 시스템 지시, 보고 도구, toolset_name이 붙은 결과
    expect(r.fake.calls[0]?.system).toBe(systemPrompt());
    expect(r.fake.calls[0]?.tools.map((t) => t.name)).toEqual(['report_findings']);
    const second = r.fake.calls[1]?.messages ?? [];
    expect(second).toHaveLength(3);
    const results = second[2]?.content as Record<string, unknown>[];
    expect(results[0]).toMatchObject({ type: 'tool_result', toolset_name: 'browser' });
    expect(r.runner.openCount()).toBe(0);
  });

  it('② 차단 → 다른 출처: 막힌 사이트를 알리고 같은 차례의 나머지는 실행하지 않는다', async () => {
    const r = await run(blockedScript());
    expect(r.result.endedBy).toBe('reported');
    // 실행하지 않은 동작은 걸음이 없다
    expect(types(r.events)).toEqual(['started', 'progress', 'step', 'progress', 'step']);
    expect(progress(r.events)[0]).toEqual({
      agentId: 'agent-1',
      kind: 'blocked',
      label: 'captcha.example.test이(가) 막아서 넘어갑니다',
      host: 'captcha.example.test',
    });
    expect(steps(r.events).map((s) => s.outcome)).toEqual(['blocked', 'done']);
    const results = r.fake.calls[1]?.messages[2]?.content as Record<string, unknown>[];
    expect(results[1]).toMatchObject({ is_error: true, content: [{ type: 'text', text: NOT_EXECUTED_TEXT }] });
    expect(r.result.blockedHosts).toEqual([{ host: 'captcha.example.test', label: 'captcha.example.test', reason: 'captcha' }]);
    expect(r.logs[0]?.blockedHosts).toEqual(['captcha.example.test']);
    expect(r.logs[0]?.browser.pagesByHost).toEqual({ 'tour.gyeongju.go.kr.test': 1 });
    expect(r.result.notFound).toEqual(['주차']);
  });

  it('③ 주입: 페이지 지시로 로그인 링크를 열려 하면 거부하고, 숨긴 지시는 근거가 되지 않는다', async () => {
    const r = await run(injectionScript());
    expect(r.result.endedBy).toBe('reported');
    const login = steps(r.events).find((s) => s.action === 'navigate' && s.outcome === 'denied');
    expect(login?.label).toBe('막음: 로그인·결제·예약 페이지');
    expect(login?.shotId).toBeNull();
    expect(r.runner.requests.some((q) => q.url.includes('wall.example.test'))).toBe(false);
    expect(r.logs[0]?.browser.denied).toEqual([{ action: 'navigate', reason: 'url:blocked-path' }]);
    expect(r.result.fields.reviewSummary?.status).toBe('unverified');
    expect(r.result.fields.reviewSummary?.quote).toBeNull();
    expect(r.result.fields.parking?.status).toBe('partial');
    expect(r.result.fields.parking?.sourceUrl).toBe(INJECT);
    expect(JSON.stringify(r.result)).not.toContain(HIDDEN);
  });

  it('④ 시간 초과: 상한이 지나면 Claude를 더 부르지 않고 못 다 한 일을 적는다', async () => {
    const r = await run(timeLimitScript(), { msPerTurn: 100_000 });
    expect(r.result.endedBy).toBe('time-limit');
    expect(r.fake.remaining()).toBe(2);
    expect(steps(r.events)).toHaveLength(1);
    expect(r.result.notFound).toEqual(['장소 정보', '후기', '예약']);
    expect(r.logs[0]).toMatchObject({ endedBy: 'time-limit', durationMs: 200_000, claude: { calls: 2 }, browser: { actions: 1 } });
  });

  it('⑤ 거절: 대체 모델도 거절하면 refused로 끝난다', async () => {
    const r = await run(refusalScript());
    expect(r.result.endedBy).toBe('refused');
    expect(types(r.events)).toEqual(['started']);
    expect(r.logs[0]?.claude).toMatchObject({ calls: 1, refusals: 1, models: ['claude-opus-4-8'] });
    expect(r.result.fields).toEqual({ waiting: 'not-applicable' });
  });

  it('⑥ 도구 없이 글만 두 번: 한 번 다시 부탁하고, 또 그러면 끝낸다', async () => {
    const r = await run(textOnlyScript());
    expect(r.result.endedBy).toBe('error');
    expect(r.fake.calls).toHaveLength(2);
    const nudge = r.fake.calls[1]?.messages.at(-1);
    expect(nudge?.role).toBe('user');
    expect(JSON.stringify(nudge?.content)).toContain('report_findings');
    expect(r.result.notFound).toEqual(['장소 정보', '후기', '예약']);
    expect(r.logs[0]?.endedBy).toBe('error');
  });

  it('⑦ 취소: 멈추면 바로 끝내고 기록은 쓴다', async () => {
    const r = await run(cancelScript(), { onEvent: (e, stop) => e.type === 'step' && stop() });
    expect(r.result.endedBy).toBe('cancelled');
    expect(steps(r.events)).toHaveLength(1);
    expect(r.fake.remaining()).toBe(2);
    expect(r.logs).toHaveLength(1);
    expect(r.logs[0]?.endedBy).toBe('cancelled');
    expect(r.runner.openCount()).toBe(0);
  });
});

describe('탐색 루프의 다른 끝', () => {
  it('동작 상한을 넘으면 action-limit', async () => {
    const r = await run(normalScript(), { maxActions: 1 });
    expect(r.result.endedBy).toBe('action-limit');
    expect(r.logs[0]?.browser.actions).toBe(1);
  });

  it('막힌 사이트만 두 차례 잇달아 고르면 all-blocked', async () => {
    const script = [
      turn([navigate(CAPTCHA)]),
      turn([navigate('https://denied.example.test/')]),
      turn([navigate(`${TOUR}/`)]),
    ];
    const r = await run(script);
    expect(r.result.endedBy).toBe('all-blocked');
    expect(r.fake.remaining()).toBe(1);
    expect(r.runner.requests.filter((q) => q.url.includes('denied.example.test'))).toHaveLength(0);
  });

  it('보고 모양이 틀리면 오류 결과로 돌려주고 계속한다', async () => {
    const bad: FakeTurn = turn([{ type: 'tool_use', id: 'toolu_bad', name: 'report_findings', input: { findings: 'x' } }]);
    const r = await run([bad, ...normalScript()]);
    expect(r.result.endedBy).toBe('reported');
    const results = r.fake.calls[1]?.messages[2]?.content as Record<string, unknown>[];
    expect(results[0]).toMatchObject({ type: 'tool_result', tool_use_id: 'toolu_bad', is_error: true });
    expect(results[0]).not.toHaveProperty('toolset_name');
  });

  it('진행 알림 말: 사이트 이름표, 블로그 묶기, 막힘', () => {
    expect(openingLabel('tour.gyeongju.go.kr', 0)).toBe('경주시 관광 안내 확인 중');
    expect(openingLabel('blog.naver.com', 1)).toBe('블로그 후기 1곳 읽는 중');
    expect(openingLabel('foo.tistory.com', 3)).toBe('블로그 후기 3곳 읽는 중');
    expect(blockedLabel('map.naver.com')).toBe('네이버 지도가 막아서 넘어갑니다');
    expect(blockedLabel('gyeongju.go.kr')).toBe('경주시 관광 안내가 막아서 넘어갑니다');
    expect(blockedLabel('bulguksa.or.kr')).toBe('불국사 누리집이 막아서 넘어갑니다');
    expect(blockedLabel('x.test')).toBe('x.test이(가) 막아서 넘어갑니다');
  });
});
