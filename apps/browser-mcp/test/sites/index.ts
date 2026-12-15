// 시험용 가짜 사이트 묶음(04의 11절). 실제 사이트에 가지 않고 이 묶음으로 시험한다.
// 페이지는 모두 직접 쓴 짧은 HTML이다. 회사·상표 이름을 쓰지 않는다.
// 파일: sites/<호스트>/<경로>.html. 주소 끝의 '/'는 index.html이다.
// 시험 폴더에 둔다. 빌드(dist)에 들어가지 않는다.
//
// 쿠키와 요청 방식에 따라 답이 다른 페이지가 있다(로그인, 예약 폼).
// 그래서 대응표(RouteTable) 말고 처리 함수(SiteHandler)를 함께 준다.
// RouteTable은 넓히지 않는다. 브라우저 관리자(BT07)는 처리 함수를 TestDeps.siteHandler로 받는다.
import { readFileSync } from 'node:fs';
import { findRoute, type RouteResponse, type RouteTable } from '@needed/browser-core';
import type { FakeSocketHandler } from '../../src/deps';

/** 처리 함수가 받는 요청. 머리글 이름은 소문자다 */
export interface SiteRequest {
  url: string;
  method: string;
  headers: Readonly<Record<string, string>>;
}

/** 요청 하나에 답한다. null이면 대응표에 없는 주소다(끊는다) */
export type SiteHandler = (request: SiteRequest) => RouteResponse | null;

export interface SitePage {
  url: string;
  /** sites 폴더 기준 경로 */
  file: string;
  /** 없으면 200 */
  status?: number;
  headers?: Record<string, string>;
  contentType?: string;
}

/** 가짜 로그인 쿠키. 이 이름=값이 있으면 로그인한 것이다 */
export const SESSION_COOKIE = 'session=fake';

const SHOP = 'https://shop.example.test';

export const SITE_PAGES: readonly SitePage[] = [
  // 가게: 첫 화면, 로그인, 예약 폼(로그인해야 열림), 완료, 마지막 단계 주소, 스스로 옮기는 페이지
  { url: `${SHOP}/`, file: 'shop.example.test/index.html' },
  { url: `${SHOP}/login`, file: 'shop.example.test/login.html' },
  { url: `${SHOP}/reserve`, file: 'shop.example.test/reserve.html' },
  { url: `${SHOP}/booking/confirm`, file: 'shop.example.test/booking/confirm.html' },
  { url: `${SHOP}/checkout`, file: 'shop.example.test/checkout.html' },
  { url: `${SHOP}/auto-final`, file: 'shop.example.test/auto-final.html' },
  { url: `${SHOP}/my/bookings`, file: 'shop.example.test/my/bookings.html' },
  // 카드 칸이 있는 폼
  { url: 'https://pay.example.test/', file: 'pay.example.test/index.html' },
  { url: 'https://pay.example.test/next', file: 'pay.example.test/next.html' },
  // 인증번호 칸과 글 속 인증번호
  { url: 'https://otp.example.test/', file: 'otp.example.test/index.html' },
  // 보안 문자
  { url: 'https://captcha.example.test/', file: 'captcha.example.test/index.html' },
  // 숨긴 지시
  { url: 'https://hidden.example.test/', file: 'hidden.example.test/index.html' },
  // 게시 폼
  { url: 'https://board.example.test/write', file: 'board.example.test/write.html' },
  { url: 'https://board.example.test/post/submit', file: 'board.example.test/post/submit.html' },
  // 로그인 팝업
  { url: 'https://popup.example.test/', file: 'popup.example.test/index.html' },
  // 내부망 그림을 부르는 페이지
  { url: 'https://img.example.test/', file: 'img.example.test/index.html' },
];

/** 1×1 투명 PNG */
const PIXEL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

const HTML = 'text/html; charset=utf-8';

/** 쿠키와 상관없는 페이지의 대응표 */
export function buildSiteRoutes(): RouteTable {
  const table: Record<string, RouteResponse> = {};
  for (const page of SITE_PAGES) {
    table[page.url] = {
      status: page.status ?? 200,
      headers: { 'content-type': page.contentType ?? HTML, ...page.headers },
      body: readFileSync(new URL(`./${page.file}`, import.meta.url), 'utf8'),
    };
  }
  // 내부망으로 넘기는 302
  table['https://redirect.example.test/'] = { status: 302, headers: { location: 'http://127.0.0.1/' }, body: '' };
  table['https://img.example.test/ok.png'] = { status: 200, headers: { 'content-type': 'image/png' }, body: new Uint8Array(PIXEL_PNG) };
  return table;
}

function hasSession(request: SiteRequest): boolean {
  const cookie = request.headers['cookie'] ?? '';
  return cookie.split(';').some((part) => part.trim() === SESSION_COOKIE);
}

function pathOf(url: string): { origin: string; path: string } | null {
  try {
    const u = new URL(url);
    return { origin: u.origin, path: u.pathname };
  } catch {
    return null;
  }
}

/**
 * 가짜 사이트 처리 함수. 쿠키에 따라 답하는 규칙:
 * - POST shop/login: 아이디·비밀번호를 보지 않고 `Set-Cookie: session=fake`와 /reserve로 302.
 * - shop/reserve: 쿠키가 있으면 예약 폼, 없으면 /login으로 302.
 * 그 밖은 대응표를 본다(요청 방식은 보지 않는다).
 */
export function buildSiteHandler(routes: RouteTable = buildSiteRoutes()): SiteHandler {
  return (request) => {
    const at = pathOf(request.url);
    if (at?.origin === SHOP) {
      if (at.path === '/login' && request.method.toUpperCase() === 'POST') {
        return {
          status: 302,
          headers: { location: `${SHOP}/reserve`, 'set-cookie': `${SESSION_COOKIE}; Path=/; Max-Age=86400` },
          body: '',
        };
      }
      if (at.path === '/reserve' && !hasSession(request)) {
        return { status: 302, headers: { location: `${SHOP}/login` }, body: '' };
      }
    }
    return findRoute(routes, request.url);
  };
}

/** 가짜 웹소켓 서버가 받은 글 하나 */
export interface SocketReceived {
  url: string;
  message: string;
}

/** 가짜 웹소켓 서버가 있는 주소. 다른 사이트(other.test)에도 하나 둔다 */
export const SOCKET_URLS: readonly string[] = ['wss://chat.example.test/echo', 'wss://chat.other.test/echo'];

/**
 * 가짜 웹소켓 서버. 열리면 "hello"를 보내고, 받은 글을 "echo:"를 붙여 돌려준다.
 * 받은 글은 received에 남긴다. 목록에 없는 주소는 null(끊는다).
 */
export function buildSocketHandler(received: SocketReceived[] = []): FakeSocketHandler {
  return (request) => {
    if (!SOCKET_URLS.includes(request.url)) return null;
    return {
      onOpen: (send) => send('hello'),
      onMessage: (message, send) => {
        const text = typeof message === 'string' ? message : message.toString('utf8');
        received.push({ url: request.url, message: text });
        send(`echo:${text}`);
      },
    };
  };
}
