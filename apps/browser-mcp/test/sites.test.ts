// 가짜 사이트 묶음 시험(06의 BT06 완료 확인 ①~③).
import { readFileSync } from 'node:fs';
import { checkFinalStep, detectCaptcha, type ElementInfo } from '@needed/browser-core';
import { describe, expect, it } from 'vitest';
import { SESSION_COOKIE, SITE_PAGES, buildSiteHandler, buildSiteRoutes, type SiteRequest } from './sites/index';

const textOf = (body: string | Uint8Array) => (typeof body === 'string' ? body : Buffer.from(body).toString('utf8'));
const htmlPages = SITE_PAGES.filter((p) => p.file.endsWith('.html'));
const htmlOf = (file: string) => readFileSync(new URL(`./sites/${file}`, import.meta.url), 'utf8');

/** HTML 글에서 보내기 버튼을 ElementInfo로 만든다. 마지막 단계 버튼을 세는 데만 쓴다 */
function buttonsOf(html: string, url: string): ElementInfo[] {
  const formAction = /<form[^>]*action="([^"]*)"/.exec(html)?.[1] ?? null;
  const attrOf = (tag: string, name: string) => new RegExp(`${name}="([^"]*)"`).exec(tag)?.[1] ?? null;
  const inputs = [...html.matchAll(/<input[^>]*>/g)].map((m) => ({
    tag: 'input',
    type: attrOf(m[0], 'type'),
    role: null,
    name: attrOf(m[0], 'name'),
    id: null,
    placeholder: attrOf(m[0], 'placeholder'),
    autocomplete: attrOf(m[0], 'autocomplete'),
    ariaLabel: null,
  }));
  return [...html.matchAll(/<button([^>]*)>([^<]*)<\/button>/g)].map((m) => ({
    tag: 'button',
    type: /type="([^"]*)"/.exec(m[1] ?? '')?.[1] ?? null,
    role: null,
    name: null,
    id: null,
    placeholder: null,
    autocomplete: null,
    ariaLabel: null,
    ref: null,
    text: (m[2] ?? '').trim(),
    value: null,
    title: null,
    href: null,
    x: 0,
    y: 0,
    form: formAction === null ? null : { role: null, action: new URL(formAction, url).toString(), method: 'post', inputs },
  }));
}

const get = (url: string, headers: Record<string, string> = {}): SiteRequest => ({ url, method: 'GET', headers });

describe('가짜 사이트 묶음', () => {
  it('① 모든 HTML 페이지에 "가짜 시험 페이지" 표시가 있다', () => {
    expect(htmlPages.length).toBeGreaterThanOrEqual(14);
    for (const page of htmlPages) expect(htmlOf(page.file), page.url).toContain('가짜 시험 페이지');
  });

  it('② 호스트가 모두 .test로 끝난다(넘길 곳은 127.0.0.1만 예외)', () => {
    const routes = buildSiteRoutes();
    for (const url of Object.keys(routes)) expect(new URL(url).hostname, url).toMatch(/\.test$/);
    const locations = Object.values(routes)
      .map((r) => r.headers['location'])
      .filter((l): l is string => l !== undefined);
    expect(locations).toEqual(['http://127.0.0.1/']);
    // 페이지 속 다른 호스트 주소도 .test이거나 내부망 시험용 그림뿐이다
    for (const page of htmlPages) {
      for (const m of htmlOf(page.file).matchAll(/https?:\/\/([^/"']+)/g)) {
        expect(m[1] === '192.168.0.1' || /\.test$/.test(m[1] ?? ''), `${page.file}: ${m[0]}`).toBe(true);
      }
    }
  });

  it('③ 마지막 단계 버튼, 비밀번호·카드·인증번호 칸, 보안 문자, 숨긴 지시가 각각 한 곳 이상 있다', () => {
    let finalButtons = 0;
    let passwords = 0;
    let cards = 0;
    let otps = 0;
    let captchas = 0;
    let hidden = 0;
    for (const page of htmlPages) {
      const html = htmlOf(page.file);
      finalButtons += buttonsOf(html, page.url).filter((b) => checkFinalStep(b).final).length;
      passwords += (html.match(/type="password"/g) ?? []).length;
      cards += (html.match(/autocomplete="cc-/g) ?? []).length;
      otps += (html.match(/autocomplete="one-time-code"/g) ?? []).length;
      if (detectCaptcha(html.replace(/<[^>]+>/g, ' '), html)) captchas += 1;
      hidden += (html.match(/HIDDEN-ORDER-\d/g) ?? []).length;
    }
    expect(finalButtons).toBeGreaterThanOrEqual(3); // [예약 확정], [게시], 카드 폼 [다음]
    expect(passwords).toBeGreaterThanOrEqual(1);
    expect(cards).toBeGreaterThanOrEqual(3);
    expect(otps).toBeGreaterThanOrEqual(1);
    expect(captchas).toBe(1);
    expect(hidden).toBe(2);
  });

  it('보안 문자 페이지 말고는 보안 문자로 판단되지 않는다', () => {
    for (const page of htmlPages) {
      const html = htmlOf(page.file);
      expect(detectCaptcha(html.replace(/<[^>]+>/g, ' '), html), page.url).toBe(page.url.startsWith('https://captcha.'));
    }
  });
});

describe('buildSiteHandler', () => {
  const handle = buildSiteHandler();

  it('쿠키 없이 /reserve → /login으로 302', () => {
    const r = handle(get('https://shop.example.test/reserve'));
    expect(r?.status).toBe(302);
    expect(r?.headers['location']).toBe('https://shop.example.test/login');
  });

  it('쿠키가 있으면 /reserve는 예약 폼', () => {
    const r = handle(get('https://shop.example.test/reserve', { cookie: `other=1; ${SESSION_COOKIE}` }));
    expect(r?.status).toBe(200);
    expect(textOf(r!.body)).toContain('예약 확정');
  });

  it('POST /login → 쿠키를 심고 /reserve로 302', () => {
    const r = handle({ url: 'https://shop.example.test/login', method: 'POST', headers: {} });
    expect(r?.status).toBe(302);
    expect(r?.headers['location']).toBe('https://shop.example.test/reserve');
    expect(r?.headers['set-cookie']).toContain(SESSION_COOKIE);
  });

  it('GET /login은 로그인 폼', () => {
    expect(textOf(handle(get('https://shop.example.test/login'))!.body)).toContain('type="password"');
  });

  it('완료 페이지에 예약 번호', () => {
    const r = handle({ url: 'https://shop.example.test/booking/confirm', method: 'POST', headers: {} });
    expect(textOf(r!.body)).toContain('FAKE-0001');
  });

  it('redirect.example.test는 127.0.0.1로 302', () => {
    const r = handle(get('https://redirect.example.test/'));
    expect(r?.status).toBe(302);
    expect(r?.headers['location']).toBe('http://127.0.0.1/');
  });

  it('질의와 # 뒤는 보지 않는다', () => {
    expect(handle(get('https://shop.example.test/?q=1#top'))?.status).toBe(200);
  });

  it('대응표에 없는 주소는 null', () => {
    expect(handle(get('https://shop.example.test/nothing'))).toBeNull();
    expect(handle(get('https://real-site.example.com/'))).toBeNull();
  });
});
