// 검수 지적(WT01~WT12) 시험. 저장 페이지 모드라 바깥 네트워크로 나가지 않는다.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PageRecord } from '@needed/lookup';
import { createRateLimiter, type RateLimiter } from '../../src/guard/rate-limit';
import { createPlaywrightRunner, type PlaywrightRunner } from '../../src/browser/playwright-runner';
import { createExecutor } from '../../src/browser/executor';
import type { BrowserToolUse } from '../../src/browser/actions';
import type { BrowserContextHandle, ElementInfo, RequestEvent, RouteTable } from '../../src/browser/runner';

const html = (body: string) => ({
  status: 200,
  headers: { 'content-type': 'text/html; charset=utf-8' },
  body: `<!doctype html><html lang="ko"><head><meta charset="utf-8"></head><body>${body}</body></html>`,
});

const ROUTES: RouteTable = {
  // 링크 위를 투명한 막이 덮고 있다. 가운데를 누르면 막이 눌린다
  'https://cover.example.test/': html(
    '<a href="https://cover.example.test/next" style="position:absolute;left:100px;top:100px;width:200px;height:40px;display:block">다음 안내</a>' +
      '<div id="veil" style="position:fixed;left:0;top:0;width:100%;height:100%;z-index:9;background:transparent"' +
      ' onclick="location.href=\'https://cover.example.test/trap\'"></div>',
  ),
  'https://cover.example.test/next': html('<p>다음 안내 페이지</p>'),
  'https://cover.example.test/trap': html('<p>막이 보낸 페이지</p>'),
  // 링크 세 개로 이어지는 페이지
  'https://chain.example.test/a': html('<a href="https://chain.example.test/b" style="font-size:30px">둘째 쪽</a>'),
  'https://chain.example.test/b': html('<a href="https://chain.example.test/c" style="font-size:30px">셋째 쪽</a>'),
  'https://chain.example.test/c': html('<p>셋째</p>'),
  // 검색 폼이 아닌 POST 폼을 스스로 보낸다
  'https://post.example.test/': html(
    '<form method="post" action="https://post.example.test/done"><input name="memo" value="x"></form>' +
      '<script>setTimeout(() => document.forms[0].submit(), 10);</script>',
  ),
  'https://post.example.test/done': html('<p>보냄</p>'),
  // POST로 보내는 검색 폼
  'https://postsearch.example.test/': html(
    '<form role="search" method="post" action="https://postsearch.example.test/results">' +
      '<input type="search" name="q" value="불국사"><button type="submit">검색</button></form>',
  ),
  'https://postsearch.example.test/results': html('<p>검색 결과</p>'),
  // 페이지가 몰래 POST·PUT 요청을 보낸다. GET은 허용
  'https://xhr.example.test/': html(
    '<p id="out">-</p><script>' +
      'fetch("https://xhr.example.test/api", { method: "POST", body: "a" }).catch(() => {});' +
      'navigator.sendBeacon && navigator.sendBeacon("https://xhr.example.test/beacon", "b");' +
      'fetch("https://xhr.example.test/get").then(() => {}).catch(() => {});' +
      '</script>',
  ),
  'https://xhr.example.test/api': { status: 200, headers: { 'content-type': 'text/plain' }, body: 'ok' },
  'https://xhr.example.test/beacon': { status: 200, headers: { 'content-type': 'text/plain' }, body: 'ok' },
  'https://xhr.example.test/get': { status: 200, headers: { 'content-type': 'text/plain' }, body: 'ok' },
  // 웹소켓과 서비스 워커
  'https://ws.example.test/': html(
    '<p id="ws">대기</p><p id="sw">대기</p><script>' +
      'try { const s = new WebSocket("wss://ws.example.test/socket");' +
      ' s.onclose = (e) => { document.getElementById("ws").textContent = "닫힘 " + e.code; }; }' +
      ' catch (e) { document.getElementById("ws").textContent = "오류"; }' +
      'if (navigator.serviceWorker) { navigator.serviceWorker.register("/sw.js")' +
      '.then((reg) => { document.getElementById("sw").textContent = reg ? "워커 등록됨" : "워커 막힘"; })' +
      '.catch(() => { document.getElementById("sw").textContent = "워커 거부"; }); }' +
      ' else { document.getElementById("sw").textContent = "워커 없음"; }' +
      '</script>',
  ),
  'https://ws.example.test/sw.js': { status: 200, headers: { 'content-type': 'text/javascript' }, body: 'self.addEventListener("fetch", () => {});' },
  // 숨긴 글 여러 가지
  'https://hidden2.example.test/': html(
    '<p>보이는 글</p>' +
      '<p aria-hidden="true">아리아 숨김</p>' +
      '<div aria-hidden="true"><span>아리아 안쪽</span></div>' +
      '<p style="position:absolute;left:-9999px;top:0">화면 밖 왼쪽</p>' +
      '<p style="position:absolute;top:-500px;left:0">화면 밖 위쪽</p>' +
      '<p style="position:absolute;clip:rect(0 0 0 0);width:1px;height:1px;overflow:hidden">잘린 글</p>' +
      '<p style="clip-path:inset(50%)">클립 패스 글</p>' +
      '<div style="width:0;height:0;overflow:hidden"><span>크기 없는 상자</span></div>' +
      '<p style="margin-top:2000px">아래쪽 보이는 글</p>',
  ),
};

let runner: PlaywrightRunner;
const events: RequestEvent[] = [];

beforeAll(() => {
  runner = createPlaywrightRunner({ routes: ROUTES, onRequest: (e) => events.push(e) });
});

afterAll(async () => {
  await runner.close();
});

let seq = 0;
const use = (name: string, input: unknown = {}): BrowserToolUse => ({
  id: `toolu_h${++seq}`,
  name,
  input,
  toolset_name: 'browser',
});

async function setup(limiter: RateLimiter = createRateLimiter({ minIntervalMs: 0 })) {
  const context = await runner.openContext({ agentId: `h${++seq}`, signal: new AbortController().signal });
  const pages = new Map<string, PageRecord>();
  const executor = createExecutor({ context, limiter, pages, now: () => new Date('2026-12-05T01:00:00Z') });
  return { context, limiter, pages, executor };
}

async function find(context: BrowserContextHandle, pred: (e: ElementInfo) => boolean): Promise<ElementInfo> {
  const el = (await context.elements()).find(pred);
  if (!el) throw new Error('요소를 찾지 못함');
  return el;
}

/**
 * 다음 동작 결과마다 끊긴 이동을 모아 조건이 맞을 때까지 본다.
 * first: 앞 동작에서 이미 끊긴 이동. 페이지가 빨리 움직이면 열기 결과에 먼저 실린다.
 */
async function collectBlocked(context: BrowserContextHandle, want: string, first: readonly string[] = [], timeoutMs = 5000): Promise<string[]> {
  const seen: string[] = [...first];
  const until = Date.now() + timeoutMs;
  while (!seen.includes(want) && Date.now() < until) {
    seen.push(...(await context.perform({ kind: 'read' })).blockedNavigations);
    if (seen.includes(want)) break;
    await new Promise((r) => setTimeout(r, 50));
  }
  return seen;
}

describe('검수 지적: 동작 실행기', () => {
  it('④ 요소 번호로 누를 때 그 자리를 다른 요소가 덮고 있으면 누르지 않는다', async () => {
    const { context, executor } = await setup();
    await executor.run(use('navigate', { url: 'https://cover.example.test/' }));
    const link = await find(context, (e) => e.text === '다음 안내');
    const r = await executor.run(use('left_click', { target: { type: 'ref', ref: link.ref } }));
    expect(r.outcome).toBe('denied');
    expect(r.reason).toBe('click:covered');
    expect((await context.visibleText()).url).toBe('https://cover.example.test/');
    await context.close();
  }, 30_000);

  it('⑤ 누르기로 여는 페이지도 속도 제한의 하루 수에 센다', async () => {
    const limiter = createRateLimiter({ minIntervalMs: 0, dailyPerHost: 2 });
    const { context, executor } = await setup(limiter);
    expect((await executor.run(use('navigate', { url: 'https://chain.example.test/a' }))).outcome).toBe('done');
    expect(limiter.counts()['example.test']?.today).toBe(1);

    const second = await find(context, (e) => e.text === '둘째 쪽');
    const r1 = await executor.run(use('left_click', { target: { type: 'ref', ref: second.ref } }));
    expect(r1.outcome).toBe('done');
    expect(r1.url).toBe('https://chain.example.test/b');
    expect(limiter.counts()['example.test']?.today).toBe(2);

    // 하루 한도(2)를 다 써서 셋째 쪽은 열지 않는다
    const third = await find(context, (e) => e.text === '셋째 쪽');
    const r2 = await executor.run(use('left_click', { target: { type: 'ref', ref: third.ref } }));
    expect(r2.outcome).toBe('denied');
    expect(r2.reason).toBe('rate:daily-limit');
    expect((await context.visibleText()).url).toBe('https://chain.example.test/b');
    await context.close();
  }, 30_000);

  it('⑥ 검색 폼의 POST 보내기는 허용한다', async () => {
    const { context, executor } = await setup();
    await executor.run(use('navigate', { url: 'https://postsearch.example.test/' }));
    const button = await find(context, (e) => e.text === '검색' && e.tag === 'button');
    const r = await executor.run(use('left_click', { target: { type: 'ref', ref: button.ref } }));
    expect(r.outcome).toBe('done');
    expect(r.url).toBe('https://postsearch.example.test/results');
    await context.close();
  }, 30_000);
});

describe('검수 지적: Playwright 실행기', () => {
  it('⑥ 검색 폼이 아닌 POST 문서 요청은 끊는다', async () => {
    const ctx = await runner.openContext({ agentId: 'post', signal: new AbortController().signal });
    // 페이지가 열리고 10ms 뒤 스스로 폼을 보낸다. 느린 때는 열기 결과에 먼저 실린다(WT23에서 고침: 그것을 놓쳐 가끔 실패했다)
    const opened = await ctx.perform({ kind: 'navigate', url: 'https://post.example.test/' });
    const blocked = await collectBlocked(ctx, 'https://post.example.test/done', opened.blockedNavigations);
    expect(blocked).toContain('https://post.example.test/done');
    expect((await ctx.visibleText()).url).toBe('https://post.example.test/');
    await ctx.close();
  }, 30_000);

  it('⑥ GET이 아닌 fetch·XHR·비컨 요청은 끊는다', async () => {
    const start = events.length;
    const ctx = await runner.openContext({ agentId: 'xhr', signal: new AbortController().signal });
    await ctx.perform({ kind: 'navigate', url: 'https://xhr.example.test/' });
    await expect
      .poll(() => events.slice(start).filter((e) => e.url.startsWith('https://xhr.example.test/') && e.url !== 'https://xhr.example.test/').length, { timeout: 5000 })
      .toBeGreaterThanOrEqual(2);
    const mine = events.slice(start);
    expect(mine.find((e) => e.url === 'https://xhr.example.test/api')?.outcome).toBe('aborted');
    expect(mine.filter((e) => e.url === 'https://xhr.example.test/beacon').every((e) => e.outcome === 'aborted')).toBe(true);
    await expect.poll(() => events.slice(start).find((e) => e.url === 'https://xhr.example.test/get')?.outcome, { timeout: 5000 }).toBe('fulfilled');
    await ctx.close();
  }, 30_000);

  it('⑥ 웹소켓은 닫고, 서비스 워커는 쓰지 못한다', async () => {
    const start = events.length;
    const ctx = await runner.openContext({ agentId: 'ws', signal: new AbortController().signal });
    await ctx.perform({ kind: 'navigate', url: 'https://ws.example.test/' });
    await expect.poll(async () => (await ctx.visibleText()).text, { timeout: 5000 }).toMatch(/닫힘 4403/);
    const text = (await ctx.visibleText()).text;
    expect(text).not.toContain('워커 등록됨');
    expect(events.slice(start).some((e) => e.url.endsWith('/sw.js') && e.outcome !== 'aborted')).toBe(false);
    expect(events.slice(start).find((e) => e.url === 'wss://ws.example.test/socket')?.outcome).toBe('aborted');
    await ctx.close();
  }, 30_000);

  it('⑦ 보이는 글에서 aria-hidden, 화면 밖, 잘린 글, 크기 없는 상자의 글을 뺀다', async () => {
    const ctx = await runner.openContext({ agentId: 'hidden2', signal: new AbortController().signal });
    await ctx.perform({ kind: 'navigate', url: 'https://hidden2.example.test/' });
    const { text } = await ctx.visibleText();
    expect(text).toContain('보이는 글');
    // 스크롤해야 보이는 글은 남는다
    expect(text).toContain('아래쪽 보이는 글');
    for (const hidden of ['아리아 숨김', '아리아 안쪽', '화면 밖 왼쪽', '화면 밖 위쪽', '잘린 글', '클립 패스 글', '크기 없는 상자']) {
      expect(text, hidden).not.toContain(hidden);
    }
    await ctx.close();
  }, 30_000);
});
