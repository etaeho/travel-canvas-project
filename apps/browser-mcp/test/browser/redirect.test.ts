// 넘기기(3xx) 시험. 다른 출처로 넘긴 응답을 처음 주소의 내용으로 주지 않는다(검수 지적 1, 9).
// 가짜 사이트 모드와 바깥 네트워크 모드(가져오기를 시험용으로 바꿈)를 둘 다 본다.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RouteResponse } from '@needed/browser-core';
import type { Space } from '../../src/browser/space';
import type { FakeSiteRequest, UpstreamRequest, UpstreamResponse } from '../../src/deps';
import { makeHarness, type Harness } from './helpers';

const EVIL = 'https://evil.example.test';
const BANK = 'https://bank.example.test';
const SECRET = 'BANK-SECRET-9d1';

/** 두 모드가 함께 쓰는 가짜 사이트. 은행이 받은 쿠키 머리글을 남긴다 */
function makeSite() {
  const bankCookies: string[] = [];
  const answer = (request: FakeSiteRequest): RouteResponse | null => {
    const html = (body: string, extra: Record<string, string> = {}): RouteResponse => ({
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8', ...extra },
      body,
    });
    const to = (location: string): RouteResponse => ({ status: 302, headers: { location }, body: '' });
    switch (request.url.split('?')[0]) {
      case `${EVIL}/`:
        return html('<title>evil</title><p>evil home</p>', { 'set-cookie': 'evil=1; Path=/; Max-Age=600' });
      case `${EVIL}/r`:
        return to(`${BANK}/me`);
      case `${EVIL}/same`:
        return to(`${EVIL}/landing`);
      case `${EVIL}/landing`:
        return html('<title>landing</title><p>same origin landing</p>');
      case `${EVIL}/r-private`:
        return to(`${BANK}/hop`);
      case `${BANK}/hop`:
        return to('http://127.0.0.1/');
      case `${BANK}/me`:
        bankCookies.push(request.headers['cookie'] ?? '');
        return html(`<title>bank</title><p>${SECRET}</p>`, { 'access-control-allow-origin': '*' });
      default:
        return null;
    }
  };
  return { answer, bankCookies };
}

type Mode = 'fake' | 'real';

function harnessFor(mode: Mode, site: ReturnType<typeof makeSite>): Harness {
  if (mode === 'fake') return makeHarness({ deps: { siteHandler: site.answer } });
  // 바깥 네트워크 모드. 가짜 사이트를 끄고, 바깥 가져오기만 시험용으로 바꾼다
  const upstream = async (request: UpstreamRequest): Promise<UpstreamResponse> => {
    const lower: Record<string, string> = {};
    for (const [k, v] of Object.entries(request.headers)) lower[k.toLowerCase()] = v;
    const got = site.answer({ url: request.url, method: request.method, headers: lower });
    if (!got) return { status: 404, headers: [['content-type', 'text/plain']], body: Buffer.from('none') };
    const headers: [string, string][] = [];
    for (const [k, v] of Object.entries(got.headers)) for (const line of v.split('\n')) headers.push([k, line]);
    return { status: got.status, headers, body: Buffer.from(typeof got.body === 'string' ? got.body : got.body) };
  };
  return makeHarness({ deps: { siteHandler: undefined, upstream } });
}

describe.each<Mode>(['fake', 'real'])('넘기기(%s 모드)', (mode) => {
  let h: Harness;
  let space: Space;
  let site: ReturnType<typeof makeSite>;
  beforeAll(async () => {
    site = makeSite();
    h = harnessFor(mode, site);
    space = await h.manager.openSpace({});
  });
  afterAll(async () => {
    await h.dispose();
  });

  it('페이지의 fetch가 다른 출처로 넘겨져도 그 내용을 읽지 못한다', async () => {
    await space.page.goto(`${EVIL}/`);
    const read = await space.page.evaluate(() =>
      fetch('/r').then(
        (r) => r.text(),
        () => 'failed',
      ),
    );
    expect(read).not.toContain(SECRET);
  });

  it('다른 출처로 넘기는 이동은 브라우저가 그 출처로 간다(처음 주소에 남의 내용을 담지 않는다)', async () => {
    await space.page.goto(`${EVIL}/r`);
    await space.settle();
    const where = await space.page.evaluate<{ origin: string; text: string }>('({ origin: location.origin, text: document.body.innerText })');
    expect(where.origin).toBe(BANK);
    expect(where.text).toContain(SECRET);
  });

  it('그림 같은 하위 요청은 다른 출처로 넘기면 끊는다', async () => {
    await space.page.goto(`${EVIL}/`);
    const loaded = await space.page.evaluate<string>(
      `new Promise((resolve) => { const img = new Image(); img.onload = () => resolve('load'); img.onerror = () => resolve('error'); img.src = '/r?img'; })`,
    );
    expect(loaded).toBe('error');
    expect(h.requests.some((r) => r.url === `${EVIL}/r?img` && r.outcome === 'aborted' && r.why === 'cross-origin-redirect')).toBe(true);
  });

  it('처음 사이트의 쿠키를 넘긴 곳에 보내지 않는다', async () => {
    await space.page.goto(`${EVIL}/`);
    await space.page.goto(`${EVIL}/r`);
    await space.settle();
    await space.page.evaluate(() => fetch('/r').catch(() => null));
    expect(site.bankCookies.length).toBeGreaterThan(0);
    for (const cookie of site.bankCookies) expect(cookie).not.toContain('evil=1');
  });

  it('넘긴 곳이 다시 내부망으로 넘기면 끊는다(넘기기마다 다시 본다)', async () => {
    await space.page.goto(`${EVIL}/r-private`).catch(() => null);
    await space.settle();
    expect(space.page.url()).not.toContain('127.0.0.1');
    expect(h.requests.some((r) => r.url.startsWith('http://127.0.0.1') && r.outcome !== 'aborted')).toBe(false);
    expect(h.requests.some((r) => r.url === `${BANK}/hop` && r.outcome === 'aborted')).toBe(true);
  });

  it('같은 출처 안의 넘기기는 따라가서 답한다', async () => {
    await space.page.goto(`${EVIL}/same`);
    await space.settle();
    expect(await space.page.evaluate<string>('document.body.innerText')).toContain('same origin landing');
    expect(space.currentUrl()).toBe(`${EVIL}/landing`);
  });
});
