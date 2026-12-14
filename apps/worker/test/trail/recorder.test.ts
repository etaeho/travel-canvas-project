// 걸음 기록 시험(05의 4-6절 1~3단계). 가짜 실행기와 동작 실행기로 걸음을 만든다.
import { describe, expect, it } from 'vitest';
import type { PageRecord, TrailStep } from '@needed/lookup';
import { createFakeRunner } from '../../src/browser/fake-runner';
import { createExecutor, type ExecResult } from '../../src/browser/executor';
import type { BrowserToolUse } from '../../src/browser/actions';
import { createRateLimiter } from '../../src/guard/rate-limit';
import { createTrailRecorder } from '../../src/trail/recorder';
import { stepLabel } from '../../src/trail/step-label';
import { fixtureRoutes } from '../../src/fixtures/index';

let n = 0;
const use = (name: string, input: unknown = {}): BrowserToolUse => ({ id: `toolu_${++n}`, name, input, toolset_name: 'browser' });

async function setup() {
  const runner = createFakeRunner({ routes: fixtureRoutes() });
  const context = await runner.openContext({ agentId: 'agent-1', signal: new AbortController().signal });
  const shots: { agentId: string; bytes: Uint8Array }[] = [];
  const emitted: TrailStep[] = [];
  const recorder = createTrailRecorder({
    agentId: 'agent-1',
    context,
    saveShot: async (agentId, bytes) => {
      shots.push({ agentId, bytes });
      return `shot-${shots.length}`;
    },
    emit: (step) => emitted.push(step),
    now: () => new Date('2026-12-05T01:00:00Z'),
  });
  const executor = createExecutor({
    context,
    limiter: createRateLimiter({ minIntervalMs: 0 }),
    pages: new Map<string, PageRecord>(),
  });
  const step = async (action: BrowserToolUse) => recorder.record(action, await executor.run(action));
  return { recorder, executor, shots, emitted, step };
}

const made = (action: BrowserToolUse, extra: Partial<ExecResult>): ExecResult => ({
  toolUseId: action.id,
  member: action.name,
  outcome: 'done',
  reason: null,
  message: '',
  url: null,
  ...extra,
});

describe('걸음 기록', () => {
  it('① 허용된 동작은 사진이 있는 걸음이 된다', async () => {
    const { step, shots, emitted } = await setup();
    const s = await step(use('navigate', { url: 'https://tour.gyeongju.go.kr.test/place/daereungwon' }));
    expect(s.outcome).toBe('done');
    expect(s.shotId).toBe('shot-1');
    expect(shots).toHaveLength(1);
    expect(shots[0]?.agentId).toBe('agent-1');
    expect(s.url).toBe('https://tour.gyeongju.go.kr.test/place/daereungwon');
    expect(s.siteLabel).toBe('tour.gyeongju.go.kr.test');
    expect(s.label).toBe('페이지 열기');
    expect(s.at).toBe('2026-12-05T10:00:00+09:00');
    expect(emitted).toEqual([s]);
  });

  it('② 거부된 동작은 사진 없이 "막음: 이유"로 남는다', async () => {
    const { step, shots } = await setup();
    const login = await step(use('navigate', { url: 'https://accounts.kakao.com/login' }));
    expect(login.outcome).toBe('denied');
    expect(login.shotId).toBeNull();
    expect(login.label).toBe('막음: 로그인 페이지');
    const js = await step(use('javascript_exec', { code: 'alert(1)' }));
    expect(js.label).toBe('막음: 쓰지 않는 동작');
    expect(js.shotId).toBeNull();
    expect(shots).toHaveLength(0);
  });

  it('② 사이트가 막은 동작도 사진 없이 남는다', async () => {
    const { step, shots } = await setup();
    const s = await step(use('navigate', { url: 'https://captcha.example.test/' }));
    expect(s.outcome).toBe('blocked');
    expect(s.shotId).toBeNull();
    expect(s.label).toBe('막힘: 보안 문자');
    expect(shots).toHaveLength(0);
  });

  it('③ 검색창 입력은 typedQuery에 검색어만, 그 밖의 입력 글자는 어디에도 없다', async () => {
    const { recorder, emitted } = await setup();
    const search = use('type', { text: '경주 영양숯불갈비' });
    const s = await recorder.record(
      search,
      made(search, { url: 'https://search.example.test/search?q=x', typedQuery: '경주 영양숯불갈비', message: '지금 페이지' }),
    );
    expect(s.typedQuery).toBe('경주 영양숯불갈비');
    expect(s.label).toBe('"경주 영양숯불갈비" 검색');

    const secret = use('type', { text: 'my-password-1234' });
    const denied = await recorder.record(
      secret,
      made(secret, { outcome: 'denied', reason: 'input:not-search', message: '검색창에만 입력합니다. my-password-1234' }),
    );
    expect(denied.typedQuery).toBeUndefined();
    expect(denied.label).toBe('막음: 검색창이 아닌 칸');
    // typedQuery가 있어도 실패한 입력이면 남기지 않는다
    const odd = use('type', { text: 'other-secret-5678' });
    await recorder.record(odd, made(odd, { outcome: 'error', reason: 'error:navigation', typedQuery: 'other-secret-5678' }));

    const all = JSON.stringify(emitted);
    expect(all).not.toContain('my-password-1234');
    expect(all).not.toContain('other-secret-5678');
    expect(all).not.toContain('지금 페이지');
  });

  it('④ seq는 1부터 빈틈 없이 매긴다', async () => {
    const { step, recorder } = await setup();
    await Promise.all([
      step(use('navigate', { url: 'https://tour.gyeongju.go.kr.test/' })),
      step(use('navigate', { url: 'https://accounts.kakao.com/login' })),
    ]);
    await step(use('read_page'));
    await step(use('screenshot'));
    const seqs = recorder.steps().map((s) => s.seq);
    expect(seqs).toEqual([1, 2, 3, 4]);
  });

  it('사진을 못 찍으면 shotId는 null이다', async () => {
    const runner = createFakeRunner({ routes: fixtureRoutes() });
    const context = await runner.openContext({ agentId: 'a', signal: new AbortController().signal });
    const recorder = createTrailRecorder({
      agentId: 'a',
      context: { ...context, thumbnail: async () => Promise.reject(new Error('닫힘')) },
      saveShot: async () => 'x',
      emit: () => {},
    });
    const action = use('read_page');
    const s = await recorder.record(action, made(action, { url: 'https://tour.gyeongju.go.kr.test/' }));
    expect(s.shotId).toBeNull();
  });
});

describe('stepLabel', () => {
  const label = (name: string, extra: Partial<ExecResult>) => stepLabel(use(name), made(use(name), extra));
  it('동작마다 쉬운 말', () => {
    expect(label('read_page', {})).toBe('페이지 읽기');
    expect(label('get_page_text', {})).toBe('페이지 읽기');
    expect(label('left_click', {})).toBe('누르기');
    expect(label('key', {})).toBe('검색 보내기');
    expect(label('screenshot', {})).toBe('화면 보기');
    expect(label('navigate', { outcome: 'error', reason: 'error:navigation' })).toBe('실패: 페이지 열기');
  });
  it('거부 이유를 사람이 읽는 말로', () => {
    expect(label('left_click', { outcome: 'denied', reason: 'click:blocked-word:결제' })).toBe('막음: 누르지 않는 버튼(결제)');
    expect(label('navigate', { outcome: 'denied', reason: 'url:blocked-path' })).toBe('막음: 로그인·결제·예약 페이지');
    expect(label('navigate', { outcome: 'denied', reason: 'url:private-address' })).toBe('막음: 내부 주소');
    expect(label('navigate', { outcome: 'denied', reason: 'host:blocked' })).toBe('막음: 막힌 사이트');
    expect(label('navigate', { outcome: 'denied', reason: 'rate:daily-limit' })).toBe('막음: 오늘 한도를 다 씀');
    expect(label('navigate', { outcome: 'blocked', reason: 'block:login-wall' })).toBe('막힘: 로그인 요구');
    expect(label('navigate', { outcome: 'blocked', reason: 'block:http-status' })).toBe('막힘: 접속 거부');
    expect(label('navigate', { outcome: 'denied', reason: 'something:new' })).toBe('막음: 허용하지 않는 동작');
  });
});
