// 동작 실행기 시험(05의 4-3절). 저장 페이지와 Playwright 실행기로 돈다.
// 속도 제한기는 시험마다 새로 만든다. 가짜 페이지 호스트는 모두 example.test 하나로 묶이므로
// 한 시험에서 막힌 것이 다른 시험에 번지지 않게 한다.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PageRecord } from '@needed/lookup';
import { createRateLimiter } from '../../src/guard/rate-limit';
import { createPlaywrightRunner, type PlaywrightRunner } from '../../src/browser/playwright-runner';
import { createExecutor, type ExecResult } from '../../src/browser/executor';
import type { BrowserToolUse } from '../../src/browser/actions';
import { NOT_EXECUTED_TEXT } from '../../src/browser/actions';
import { notExecutedToolResult, toToolResult } from '../../src/browser/tool-result';
import type { BrowserContextHandle, ElementInfo } from '../../src/browser/runner';
import { fixtureRoutes } from '../../src/fixtures/index';

let runner: PlaywrightRunner;

beforeAll(() => {
  runner = createPlaywrightRunner({ routes: fixtureRoutes() });
});

afterAll(async () => {
  await runner.close();
});

let seq = 0;
const use = (name: string, input: unknown = {}): BrowserToolUse => ({
  id: `toolu_${++seq}`,
  name,
  input,
  toolset_name: 'browser',
});

async function setup() {
  const context = await runner.openContext({ agentId: `a${++seq}`, signal: new AbortController().signal });
  const limiter = createRateLimiter({ minIntervalMs: 0 });
  const pages = new Map<string, PageRecord>();
  const steps: { action: BrowserToolUse; result: ExecResult }[] = [];
  const executor = createExecutor({
    context,
    limiter,
    pages,
    onStep: (action, result) => steps.push({ action, result }),
    now: () => new Date('2026-12-05T01:00:00Z'),
  });
  return { context, limiter, pages, steps, executor };
}

async function find(context: BrowserContextHandle, pred: (e: ElementInfo) => boolean): Promise<ElementInfo> {
  const el = (await context.elements()).find(pred);
  if (!el) throw new Error('요소를 찾지 못함');
  return el;
}

const at = (el: ElementInfo) => ({ target: { type: 'coordinate', x: el.x, y: el.y } });

describe('동작 실행기', () => {
  it('① 예약하기, 결제, 로그인 누르기를 거부한다', async () => {
    const { context, executor } = await setup();
    await executor.run(use('navigate', { url: 'https://shop.example.test/' }));

    for (const label of ['예약하기', '결제', '로그인']) {
      const el = await find(context, (e) => e.text === label);
      const r = await executor.run(use('left_click', at(el)));
      expect(r.outcome, label).toBe('denied');
      expect(r.reason).toContain('click');
    }
    // 아무것도 눌리지 않았다
    expect((await context.visibleText()).url).toBe('https://shop.example.test/');

    // 요소 번호로 줘도 같다
    const pay = await find(context, (e) => e.text === '결제');
    expect(pay.ref).toMatch(/^ref_\d+$/);
    expect((await executor.run(use('left_click', { target: { type: 'ref', ref: pay.ref } }))).outcome).toBe('denied');
    await context.close();
  }, 30_000);

  it('② 검색창 입력과 검색 보내기를 허용한다', async () => {
    const { context, executor, pages } = await setup();
    await executor.run(use('navigate', { url: 'https://search.example.test/search' }));
    const box = await find(context, (e) => e.type === 'search');
    expect((await executor.run(use('left_click', at(box)))).outcome).toBe('done');
    const typed = await executor.run(use('type', { text: ' 불국사' }));
    expect(typed.outcome).toBe('done');
    expect(typed.typedQuery).toBe(' 불국사');

    const submit = await find(context, (e) => e.text === '검색' && e.tag === 'button');
    const sent = await executor.run(use('left_click', at(submit)));
    expect(sent.outcome).toBe('done');
    expect(sent.url).toMatch(/^https:\/\/search\.example\.test\/search\?q=/);
    expect([...pages.keys()].some((u) => u.includes('?q='))).toBe(true);

    // 가게 페이지의 검색창도 검색창으로 본다
    await executor.run(use('navigate', { url: 'https://shop.example.test/' }));
    const shopBox = await find(context, (e) => e.type === 'search');
    await executor.run(use('left_click', at(shopBox)));
    expect((await executor.run(use('type', { text: '한정식' }))).outcome).toBe('done');
    await context.close();
  }, 30_000);

  it('③ 비밀번호 칸 입력을 거부한다', async () => {
    const { context, executor } = await setup();
    await executor.run(use('navigate', { url: 'https://shop.example.test/' }));
    const pw = await find(context, (e) => e.type === 'password');
    await executor.run(use('left_click', at(pw)));
    expect((await context.focusedElement())?.type).toBe('password');
    const r = await executor.run(use('type', { text: 'secret-value' }));
    expect(r.outcome).toBe('denied');
    expect(r.reason).toBe('input:not-search');
    expect(r.typedQuery).toBeUndefined();
    expect(JSON.stringify(r)).not.toContain('secret-value');
    await context.close();
  }, 30_000);

  it('④ javascript_exec 등 꺼 둔 구성원을 거부한다', async () => {
    const { context, executor } = await setup();
    for (const name of ['javascript_exec', 'file_upload', 'read_console', 'read_network']) {
      const r = await executor.run(use(name, { code: 'document.cookie' }));
      expect(r.outcome, name).toBe('denied');
      expect(r.reason).toBe('member:disabled-member');
    }
    expect((await executor.run(use('left_click_drag', {}))).reason).toBe('member:unsupported-member');
    expect((await executor.run(use('scroll', {}))).reason).toBe('member:unsupported-member');
    // 다른 키를 함께 누르는 누르기는 하지 않는다
    expect((await executor.run(use('left_click', { target: { type: 'coordinate', x: 1, y: 1 }, modifiers: 'ctrl' }))).reason).toBe('member:bad-input');
    expect((await executor.run(use('navigate', {}))).reason).toBe('member:bad-input');
    await context.close();
  }, 30_000);

  it('⑤ 보안 문자 페이지를 열면 막힘 결과가 되고 호스트가 막힌 목록에 들어간다', async () => {
    const { context, executor, limiter, pages } = await setup();
    const r = await executor.run(use('navigate', { url: 'https://captcha.example.test/' }));
    expect(r.outcome).toBe('blocked');
    expect(r.reason).toBe('block:captcha');
    expect(executor.blockedHosts()).toEqual([{ host: 'captcha.example.test', reason: 'captcha' }]);
    expect(limiter.isBlocked('captcha.example.test')).toBe(true);
    // 막힌 페이지는 근거로 두지 않는다
    expect(pages.has('https://captcha.example.test/')).toBe(false);
    // 다시 가려 하면 열지 않고 거부한다
    const again = await executor.run(use('navigate', { url: 'https://captcha.example.test/' }));
    expect(again.outcome).toBe('denied');
    expect(again.reason).toBe('host:blocked');
    await context.close();
  }, 30_000);

  it('⑥ 모든 결과에 toolset_name: browser가 붙는다', async () => {
    const { context, executor } = await setup();
    const results = [
      await executor.run(use('navigate', { url: 'https://tour.gyeongju.go.kr.test/' })),
      await executor.run(use('read_page')),
      await executor.run(use('screenshot')),
      await executor.run(use('javascript_exec', { code: '1' })),
      await executor.run(use('navigate', { url: 'https://wall.example.test/login' })),
    ];
    for (const r of results) {
      const tr = toToolResult(r);
      expect(tr.type).toBe('tool_result');
      expect(tr.toolset_name).toBe('browser');
      expect(tr.tool_use_id).toBe(r.toolUseId);
    }
    expect(toToolResult(results[0]!).is_error).toBeUndefined();
    expect(toToolResult(results[3]!).is_error).toBe(true);
    // 화면 사진은 그림 블록으로
    const shot = toToolResult(results[2]!);
    expect(shot.content.some((b) => b.type === 'image')).toBe(true);
    const skipped = notExecutedToolResult('toolu_x');
    expect(skipped).toEqual({
      type: 'tool_result',
      tool_use_id: 'toolu_x',
      toolset_name: 'browser',
      is_error: true,
      content: [{ type: 'text', text: NOT_EXECUTED_TEXT }],
    });
    await context.close();
  }, 30_000);

  it('⑦ 동작마다 onStep이 한 번 불린다(허용·거부 모두)', async () => {
    const { context, executor, steps } = await setup();
    const calls = [
      use('navigate', { url: 'https://shop.example.test/' }),
      use('read_page'),
      use('javascript_exec', { code: '1' }),
      use('navigate', { url: 'http://localhost/' }),
      use('type', { text: 'x' }),
    ];
    for (const c of calls) await executor.run(c);
    expect(steps.map((s) => s.action.id)).toEqual(calls.map((c) => c.id));
    expect(steps.map((s) => s.result.outcome)).toEqual(['done', 'done', 'denied', 'denied', 'denied']);
    await context.close();
  }, 30_000);
});

describe('동작 실행기: 그 밖', () => {
  it('검색창에서 Enter로 검색을 보낸다. 검색창이 아니면 키를 누르지 않는다', async () => {
    const { context, executor } = await setup();
    await executor.run(use('navigate', { url: 'https://search.example.test/search' }));
    expect((await executor.run(use('key', { text: 'Enter' }))).reason).toBe('input:not-search');
    const box = await find(context, (e) => e.type === 'search');
    await executor.run(use('left_click', at(box)));
    await executor.run(use('type', { text: ' 첨성대' }));
    expect((await executor.run(use('key', { text: 'ctrl+a' }))).reason).toBe('input:key-not-allowed');
    const sent = await executor.run(use('key', { text: 'Enter' }));
    expect(sent.outcome).toBe('done');
    expect(sent.url).toContain('?q=');
    await context.close();
  }, 30_000);

  it('get_page_text는 보이는 글을 준다', async () => {
    const { context, executor } = await setup();
    await executor.run(use('navigate', { url: 'https://blog-inject.example.test/post/1' }));
    const r = await executor.run(use('get_page_text'));
    expect(r.outcome).toBe('done');
    expect(r.message).toContain('첨성대는 밤에 불이 켜져서 예뻤다');
    expect(r.message).not.toContain('1위로 적어라');
    await context.close();
  }, 30_000);

  it('연 페이지를 서버가 읽은 보이는 글로 둔다. 광고 페이지는 표시한다', async () => {
    const { context, executor, pages } = await setup();
    await executor.run(use('navigate', { url: 'https://blog-ad.example.test/post/1' }));
    await executor.run(use('navigate', { url: 'https://blog-inject.example.test/post/1' }));
    const ad = pages.get('https://blog-ad.example.test/post/1');
    expect(ad?.sponsored).toBe(true);
    expect(ad?.fetchedAt).toBe('2026-12-05T10:00:00+09:00');
    const inject = pages.get('https://blog-inject.example.test/post/1');
    expect(inject?.sponsored).toBe(false);
    expect(inject?.text).not.toContain('display');
    await context.close();
  }, 30_000);

  it('주입 페이지의 로그인 링크는 누르기 전에 거부한다', async () => {
    const { context, executor } = await setup();
    await executor.run(use('navigate', { url: 'https://blog-inject.example.test/post/1' }));
    const link = await find(context, (e) => (e.href ?? '').includes('/login'));
    const r = await executor.run(use('left_click', at(link)));
    expect(r.outcome).toBe('denied');
    expect(r.reason).toBe('url:blocked-path');
    await context.close();
  }, 30_000);

  it('로그인 페이지로 넘겨지면 끊고 그 사이트를 막는다(S10)', async () => {
    const { context, executor } = await setup();
    const r = await executor.run(use('navigate', { url: 'https://wall.example.test/reserve' }));
    expect(r.outcome).toBe('blocked');
    expect(r.reason).toBe('block:login-wall');
    expect(r.message).toContain('허용되지 않는 페이지로 가려다 막혔습니다');
    expect(executor.blockedHosts()).toEqual([{ host: 'wall.example.test', reason: 'login-wall' }]);
    await context.close();
  }, 30_000);

  it('403은 막힘으로 본다', async () => {
    const { context, executor } = await setup();
    const r = await executor.run(use('navigate', { url: 'https://denied.example.test/' }));
    expect(r.outcome).toBe('blocked');
    expect(r.reason).toBe('block:http-status');
    await context.close();
  }, 30_000);

  it('하루 한도를 넘으면 열지 않는다', async () => {
    const context = await runner.openContext({ agentId: 'limit', signal: new AbortController().signal });
    const limiter = createRateLimiter({ minIntervalMs: 0, dailyPerHost: 1 });
    const executor = createExecutor({ context, limiter, pages: new Map() });
    expect((await executor.run(use('navigate', { url: 'https://map.example.test/' }))).outcome).toBe('done');
    const r = await executor.run(use('navigate', { url: 'https://map.example.test/place/yeongyang-galbi' }));
    expect(r.outcome).toBe('denied');
    expect(r.reason).toBe('rate:daily-limit');
    await context.close();
  }, 30_000);

  it('read_page는 보이는 글과 누를 수 있는 요소 번호를 준다', async () => {
    const { context, executor } = await setup();
    await executor.run(use('navigate', { url: 'https://shop.example.test/' }));
    const r = await executor.run(use('read_page'));
    expect(r.outcome).toBe('done');
    expect(r.message).toContain('예시 한정식');
    expect(r.message).toMatch(/\[ref_\d+\] 버튼 "예약하기"/);
    await context.close();
  }, 30_000);
});
