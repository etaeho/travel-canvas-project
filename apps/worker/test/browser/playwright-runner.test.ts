// Playwright 실행기 시험. 모두 저장 페이지(routes) 모드다. 바깥 네트워크로 나가지 않는다.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkUrl } from '../../src/guard/url-guard';
import { createPlaywrightRunner, type PlaywrightRunner } from '../../src/browser/playwright-runner';
import type { RequestEvent, RouteTable } from '../../src/browser/runner';
import { fixtureRoutes } from '../../src/fixtures/index';

const html = (body: string) => ({
  status: 200,
  headers: { 'content-type': 'text/html; charset=utf-8' },
  body: `<!doctype html><html lang="ko"><head><meta charset="utf-8"></head><body>${body}</body></html>`,
});

/** 저장 페이지에 이 시험에서만 쓰는 페이지를 더한다 */
const ROUTES: RouteTable = {
  ...fixtureRoutes(),
  // 내려받기
  'https://files.example.test/menu.pdf': {
    status: 200,
    headers: { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="menu.pdf"' },
    body: '%PDF-1.4 시험용',
  },
  // 대응표에 없는 곳으로 가는 하위 요청
  'https://leak.example.test/': html(
    '<p>바깥 요청</p><img src="https://img.example.invalid/a.png">' +
      '<script>fetch("https://api.example.invalid/x").catch(() => {});</script>' +
      '<iframe src="https://frame.example.invalid/"></iframe>',
  ),
  // 페이지가 스스로 로그인 페이지로 넘긴다
  'https://jump.example.test/': html(
    '<p>넘기는 페이지</p><script>setTimeout(() => { location.href = "https://wall.example.test/login"; }, 10);</script>',
  ),
  // 팝업을 연다
  'https://popup.example.test/': html(
    '<p>팝업</p><script>window.open("https://map.example.test/", "_blank");</script>',
  ),
  // 브라우저 정보를 보여 준다
  'https://ua.example.test/': html('<p id="ua"></p><script>document.getElementById("ua").textContent = navigator.userAgent;</script>'),
  // 숨긴 글
  'https://hidden.example.test/': html(
    '<p>보이는 글</p><p style="display:none">숨긴 글</p>' +
      '<p style="color:#fff;background:#fff">흰 글씨</p><p style="opacity:0">투명한 글</p>',
  ),
};

/** 주소 검사와 같은 기준. 실제 실행기에서는 서버 코드가 넣는다 */
const guard = (url: string) => checkUrl(url).ok;

let runner: PlaywrightRunner;
const events: RequestEvent[] = [];

beforeAll(() => {
  runner = createPlaywrightRunner({ routes: ROUTES, onRequest: (e) => events.push(e) });
}, 60_000);

afterAll(async () => {
  await runner.close();
});

function open(agentId: string, signal = new AbortController().signal) {
  return runner.openContext({ agentId, signal });
}

/** JPEG의 SOF 표시에서 폭과 높이를 읽는다 */
function jpegSize(bytes: Uint8Array): { width: number; height: number } | null {
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) return null;
    const marker = bytes[i + 1] ?? 0;
    const length = ((bytes[i + 2] ?? 0) << 8) | (bytes[i + 3] ?? 0);
    if (marker >= 0xc0 && marker <= 0xc3) {
      const height = ((bytes[i + 5] ?? 0) << 8) | (bytes[i + 6] ?? 0);
      const width = ((bytes[i + 7] ?? 0) << 8) | (bytes[i + 8] ?? 0);
      return { width, height };
    }
    i += 2 + length;
  }
  return null;
}

describe('Playwright 실행기', () => {
  it('① User-Agent에 NeededBot이 붙는다', async () => {
    const ctx = await open('ua');
    await ctx.perform({ kind: 'navigate', url: 'https://ua.example.test/' });
    const raw = await ctx.perform({ kind: 'read' });
    expect(raw.error).toBeNull();
    expect(raw.text).toMatch(/Mozilla\/5\.0 .* NeededBot\/0\.1/);
    await ctx.close();
  }, 30_000);

  it('② 로그인 주소로 넘겨지면 요청이 끊긴다', async () => {
    const ctx = await open('login');
    ctx.setNavigationGuard(guard);

    // 서버가 302로 로그인 페이지로 넘긴다
    const redirected = await ctx.perform({ kind: 'navigate', url: 'https://wall.example.test/reserve' });
    expect(redirected.blockedNavigations).toContain('https://wall.example.test/login');
    expect(redirected.url).not.toContain('/login');
    expect(redirected.error).not.toBeNull();

    // 로그인 주소를 바로 열어도 끊긴다
    const direct = await ctx.perform({ kind: 'navigate', url: 'https://wall.example.test/login' });
    expect(direct.blockedNavigations).toEqual(['https://wall.example.test/login']);
    expect(direct.url).not.toContain('/login');

    // 페이지가 스스로 넘기는 이동도 끊긴다. 다음 동작 결과에 붙는다
    const jump = await ctx.perform({ kind: 'navigate', url: 'https://jump.example.test/' });
    expect(jump.error).toBeNull();
    // 끊긴 이동이 기록될 때까지 동작 결과를 모은다(정해진 시간만 기다리면 느린 기계에서 틀린다)
    const seen = [...jump.blockedNavigations];
    let after = jump;
    const until = Date.now() + 10_000;
    while (!seen.includes('https://wall.example.test/login') && Date.now() < until) {
      await new Promise((r) => setTimeout(r, 50));
      after = await ctx.perform({ kind: 'read' });
      seen.push(...after.blockedNavigations);
    }
    expect(seen).toContain('https://wall.example.test/login');
    expect(after.url).toBe('https://jump.example.test/');
    await ctx.close();
  }, 30_000);

  it('③ 내려받기를 막는다', async () => {
    const ctx = await open('download');
    ctx.setNavigationGuard(guard);
    const raw = await ctx.perform({ kind: 'navigate', url: 'https://files.example.test/menu.pdf' });
    expect(raw.blockedDownloads).toEqual(['https://files.example.test/menu.pdf']);
    expect(raw.url).not.toContain('menu.pdf');
    await ctx.close();
  }, 30_000);

  it('④ routes 모드에서는 바깥으로 나가는 요청이 0개다', async () => {
    const start = events.length;
    const ctx = await open('offline');
    ctx.setNavigationGuard(guard);
    await ctx.perform({ kind: 'navigate', url: 'https://leak.example.test/' });
    // 대응표에 없는 주소
    const missing = await ctx.perform({ kind: 'navigate', url: 'https://unknown.example.test/' });
    expect(missing.error).not.toBeNull();
    // 하위 요청이 모두 처리될 때까지 기다린다
    const wanted = ['https://img.example.invalid/a.png', 'https://api.example.invalid/x', 'https://frame.example.invalid/'];
    await expect
      .poll(() => wanted.every((u) => events.slice(start).some((e) => e.url === u)), { timeout: 10_000 })
      .toBe(true);
    await ctx.close();

    const mine = events.slice(start);
    const outside = mine.filter((e) => e.outcome === 'continued');
    expect(outside.length).toBe(0);
    // 하위 요청과 모르는 주소는 끊겼다
    const aborted = mine.filter((e) => e.outcome === 'aborted').map((e) => e.url);
    expect(aborted).toEqual(
      expect.arrayContaining([
        'https://img.example.invalid/a.png',
        'https://api.example.invalid/x',
        'https://frame.example.invalid/',
        'https://unknown.example.test/',
      ]),
    );
    expect(mine.some((e) => e.outcome === 'fulfilled' && e.url === 'https://leak.example.test/')).toBe(true);
  }, 30_000);

  it('⑤ signal을 끊으면 문맥이 닫힌다', async () => {
    const controller = new AbortController();
    const ctx = await open('abort', controller.signal);
    await ctx.perform({ kind: 'navigate', url: 'https://hidden.example.test/' });
    controller.abort();
    await new Promise((r) => setTimeout(r, 100));
    await expect(ctx.visibleText()).rejects.toThrow('닫혔습니다');
    await expect(ctx.perform({ kind: 'read' })).rejects.toThrow('닫혔습니다');

    // 이미 끊긴 signal로는 열지 않는다
    const done = new AbortController();
    done.abort();
    await expect(open('aborted', done.signal)).rejects.toThrow();
  }, 30_000);

  it('⑥ 한 문맥에 심은 쿠키·저장소가 다른 문맥에 없다(C10)', async () => {
    const a = await open('agent-a');
    const b = await open('agent-b');
    a.setNavigationGuard(guard);
    b.setNavigationGuard(guard);

    await a.perform({ kind: 'navigate', url: 'https://cookie.example.test/set' });
    expect((await a.visibleText()).text).toContain('심었습니다');
    await a.perform({ kind: 'navigate', url: 'https://cookie.example.test/read' });
    const seenByA = (await a.visibleText()).text;
    expect(seenByA).toContain('needed_test=planted');

    await b.perform({ kind: 'navigate', url: 'https://cookie.example.test/read' });
    const seenByB = (await b.visibleText()).text;
    expect(seenByB).not.toContain('planted');
    expect(seenByB).toContain('쿠키: 없음');
    expect(seenByB).toContain('저장소: 없음');
    await a.close();
    await b.close();
  }, 30_000);

  it('⑦ thumbnail()은 폭 320 안팎의 JPEG이다', async () => {
    const ctx = await open('shot');
    ctx.setNavigationGuard(guard);
    await ctx.perform({ kind: 'navigate', url: 'https://tour.gyeongju.go.kr.test/' });
    const shot = await ctx.thumbnail();
    expect(shot[0]).toBe(0xff);
    expect(shot[1]).toBe(0xd8);
    const size = jpegSize(shot);
    expect(size).not.toBeNull();
    expect(size!.width).toBeGreaterThanOrEqual(300);
    expect(size!.width).toBeLessThanOrEqual(340);
    expect(size!.height).toBe(200);
    await ctx.close();
  }, 30_000);
});

describe('Playwright 실행기: 그 밖', () => {
  it('visibleText()는 숨긴 글, 흰 바탕의 흰 글씨, 투명한 글을 넣지 않는다', async () => {
    const ctx = await open('hidden');
    const raw = await ctx.perform({ kind: 'navigate', url: 'https://hidden.example.test/' });
    expect(raw.status).toBe(200);
    expect(raw.html).toContain('숨긴 글');
    const page = await ctx.visibleText();
    expect(page.url).toBe('https://hidden.example.test/');
    expect(page.status).toBe(200);
    expect(page.text).toContain('보이는 글');
    expect(page.text).not.toContain('숨긴 글');
    expect(page.text).not.toContain('흰 글씨');
    expect(page.text).not.toContain('투명한 글');
    await ctx.close();
  }, 30_000);

  it('응답 코드를 그대로 돌려준다', async () => {
    const ctx = await open('status');
    const raw = await ctx.perform({ kind: 'navigate', url: 'https://denied.example.test/' });
    expect(raw.status).toBe(403);
    expect(raw.error).toBeNull();
    await ctx.close();
  }, 30_000);

  it('팝업은 닫는다', async () => {
    const ctx = await open('popup');
    const raw = await ctx.perform({ kind: 'navigate', url: 'https://popup.example.test/' });
    await new Promise((r) => setTimeout(r, 300));
    expect(raw.url).toBe('https://popup.example.test/');
    const pages = ctx.pageCount();
    expect(pages).toBe(1);
    await ctx.close();
  }, 30_000);

  it('검사 함수가 없으면 주소 검사 기준으로 끊는다', async () => {
    const ctx = await open('default-guard');
    const raw = await ctx.perform({ kind: 'navigate', url: 'https://wall.example.test/login' });
    expect(raw.blockedNavigations).toEqual(['https://wall.example.test/login']);
    await ctx.close();
  }, 30_000);
});
