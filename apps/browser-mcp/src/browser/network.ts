// 모든 요청 검사(04의 5-1절). 끌 수 없다.
// 1. 모든 요청: 내부망·스킴 검사와 이름 풀이 검사(30초 기억). 사람이 연 요청도 같다.
//    바깥 가져오기는 검사한 IP로만 잇는다(pinned-fetch.ts). 이름을 다시 풀지 않는다.
// 2. 넘기기는 직접 따라가며 넘길 곳마다 1을 다시 한다. route.continue()는 쓰지 않는다.
//    (route.fulfill로 3xx를 주면 Chromium은 넘긴 곳 요청을 가로채기에 넘기지 않고 바로 보낸다. 2026-12-15 확인)
//    같은 출처 안에서만 따라간다. 다른 출처로 넘기면 문서 요청은 옮기는 짧은 페이지로 답하고(브라우저가
//    새로 요청해 다시 검사받는다), 그 밖의 요청은 끊는다. 남의 출처 응답을 처음 주소의 내용으로 주지 않는다.
// 3. AI 동작 중인 공간의 문서 요청과 GET이 아닌 요청은 마지막 단계 주소를 더 본다. 걸리면 끊는다.
//    글자 없는 아이콘 버튼을 누른 동작이면 GET이 아닌 요청을 모두 끊는다.
// 4. AI 동작 중인 공간의 탭 문서 요청은 사이트 간격을 거친다. 사람이 연 이동은 세지 않는다.
// 5. 웹소켓은 서버가 검사한 IP로 직접 잇고 글을 옮긴다(websocket.ts, D16). 주소 검사는 1과 같다.
//    공간의 페이지마다 page.routeWebSocket을 건다. 공간이 없는 페이지의 웹소켓은 끊는다.
// 6. 가짜 사이트 모드에서는 대응표에 있는 것만 답하고 나머지는 끊는다.
// 7. 이 둘(route, routeWebSocket)을 거치지 않는 연결(워커 웹소켓, 공유 워커 fetch, 미리 잇기)은
//    막는 프록시로만 나가고 모두 거절된다(blocking-proxy.ts, D17).
import { lookup } from 'node:dns/promises';
import type { BrowserContext, Frame, Page, Request, Route } from 'playwright';
import { isIP } from 'node:net';
import {
  classifyUrl,
  findRoute,
  isFinalStepRequest,
  isPrivateAddress,
  maskSecretText,
  siteOf,
  type RateLimiter,
  type Resolve,
  type RouteResponse,
  type RouteTable,
} from '@needed/browser-core';
import type { FakeSiteHandler, FakeSocketHandler, RequestEvent, UpstreamFetch, UpstreamResponse } from '../deps';

import { createPinnedFetch } from './pinned-fetch';
import { SOCKET_HARDEN_JS, handleWebSocket } from './websocket';

export type { RequestEvent } from '../deps';

/** 이름 풀이 결과를 기억하는 시간 */
const RESOLVE_CACHE_MS = 30_000;
/** 따라갈 넘기기 수 */
const MAX_REDIRECTS = 5;

/** 응답을 그대로 넘길 때 빼는 머리글. 본문은 이미 풀었고 길이는 다시 센다 */
const DROP_RESPONSE_HEADERS = new Set(['content-encoding', 'content-length', 'transfer-encoding', 'connection', 'keep-alive']);

/** 요청 하나의 답. 넘기기는 따라가지 않은 것 */
type Hop = (url: string, method: string, first: boolean) => Promise<UpstreamResponse | null>;

/** 넘긴 곳 요청에 넣지 않는 머리글(GET으로 바꾸므로 본문 머리글을 뺀다) */
function withoutBodyHeaders(headers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    if (/^content-(type|length|encoding|language|location)$/i.test(k) || /^cookie$/i.test(k)) continue;
    out[k] = v;
  }
  return out;
}

/**
 * 다른 출처로 넘길 때 처음 주소 자리에 주는 짧은 페이지. 넘길 곳으로 바로 옮긴다.
 * 남의 내용은 담지 않는다. 옮긴 뒤의 요청은 브라우저가 새로 보내므로 요청 검사를 다시 거친다.
 */
export function bridgePage(target: string): string {
  const json = JSON.stringify(target).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
  return `<!doctype html><meta charset="utf-8"><title></title><script>location.replace(${json})</script>`;
}
/** 요청 하나를 가져오는 시간 */
const DEFAULT_TIMEOUT_MS = 30_000;

export type LimitReason = 'daily-limit' | 'blocked' | 'aborted';

export interface NetworkGuardOptions {
  /** 가짜 사이트 대응표 */
  routes?: RouteTable;
  /** 가짜 사이트 처리 함수. routes보다 먼저 본다 */
  siteHandler?: FakeSiteHandler;
  /** 가짜 웹소켓 서버(가짜 사이트 모드) */
  socketHandler?: FakeSocketHandler;
  /** 페이지가 웹소켓으로 보내는 글을 보내도 되는가. 거짓이면 그 글을 버린다. 없으면 모두 보낸다 */
  allowSocketFrame?(page: Page, url: string, text: string): boolean;
  /** 이름 → IP. 기본은 운영체제의 이름 풀이 */
  resolve?: Resolve;
  limiter: RateLimiter;
  /** 이 페이지의 공간이 AI 동작 중인가 */
  isAiActing(page: Page): boolean;
  /** 이 페이지의 공간이 하는 AI 동작이 GET이 아닌 요청을 모두 마지막 단계로 보는가(아이콘 버튼) */
  isStrictAction?(page: Page): boolean;
  /** AI 동작이 끝난 뒤 지켜보는 중이고 사람이 아직 누르지 않았는가. 참이면 마지막 단계 요청을 끊는다 */
  watchFinalStep?(page: Page): boolean;
  /** AI 동작 중이나 지켜보는 동안 마지막 단계 요청을 끊었다 */
  onFinalStepHit(page: Page, url: string): void;
  /** AI 동작 중 사이트 간격·하루 한도·쉬는 사이트로 이동을 끊었다 */
  onLimited(page: Page, url: string, reason: LimitReason): void;
  /** 탭 문서 요청을 내부망·넘기기 검사·대응표 없음으로 끊었다(마지막 단계·간격 말고) */
  onBlocked?(page: Page, url: string, why: string): void;
  onRequest?: (event: RequestEvent) => void;
  /** 바깥 가져오기를 바꾼다(시험 전용) */
  upstream?: UpstreamFetch;
  /** 이름을 푼 IP가 내부망인가(시험 전용으로 바꾼다) */
  isPrivateAddress?: (ip: string) => boolean;
  now?: () => number;
  timeoutMs?: number;
}

export interface NetworkGuard {
  /** 처리 중인 탭 문서 요청 수. 동작 뒤 가라앉기를 기다리는 데 쓴다 */
  pendingNavigations(page: Page): number;
  /** 넘기기를 직접 따라가 답했으면 실제 주소. 아니면 그대로 */
  finalUrlOf(page: Page, url: string): string;
  /** 이 페이지의 웹소켓을 검사해 잇는다. 공간이 페이지를 맡을 때 부른다 */
  routeSocketsOf(page: Page): Promise<void>;
}

/** 운영체제의 이름 풀이 */
const systemResolve: Resolve = async (host) => (await lookup(host, { all: true, verbatim: true })).map((a) => a.address);

function headerOf(headers: Readonly<Record<string, string>>, name: string): string | null {
  for (const [key, value] of Object.entries(headers)) if (key.toLowerCase() === name) return value;
  return null;
}

/** 쿠키 머리글에 Set-Cookie의 이름=값을 넣는다(가짜 사이트 모드에서 넘기기를 따라갈 때) */
function mergeCookie(cookieHeader: string, setCookie: string): string {
  const jar = new Map<string, string>();
  for (const part of cookieHeader.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name) jar.set(name, rest.join('='));
  }
  for (const line of setCookie.split('\n')) {
    const [name, ...rest] = (line.split(';')[0] ?? '').trim().split('=');
    if (name) jar.set(name, rest.join('='));
  }
  return [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
}

function pageOf(request: Request): Page | null {
  try {
    return request.frame().page();
  } catch {
    return null; // 서비스 워커 등 틀이 없는 요청
  }
}

/**
 * 요청에 붙일 쿠키 머리글. 브라우저 문맥의 쿠키 가운데 이 주소에 맞는 것.
 * 다른 사이트에서 보낸 요청이면 SameSite=None만, 탭 이동(GET)이면 Lax도 붙인다.
 * 브라우저가 붙인 Sec-Fetch-Site를 먼저 보고, 없으면(http 주소) 틀의 주소와 사이트를 견준다.
 */
async function cookieHeaderFor(context: BrowserContext, request: Request, url: string, headers: Record<string, string>): Promise<string> {
  const fetchSite = headerOf(headers, 'sec-fetch-site');
  let crossSite: boolean;
  if (fetchSite !== null) crossSite = fetchSite === 'cross-site';
  else {
    let from = '';
    try {
      from = request.frame().url();
    } catch {
      from = '';
    }
    crossSite = /^https?:/i.test(from) && siteOf(new URL(from).hostname) !== siteOf(new URL(url).hostname);
  }
  const topLevelGet = request.isNavigationRequest() && request.resourceType() === 'document' && request.method().toUpperCase() === 'GET';
  const cookies = await context.cookies(url);
  return cookies
    .filter((c) => !crossSite || c.sameSite === 'None' || (c.sameSite === 'Lax' && topLevelGet))
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');
}

/** 주소의 사이트. http(s)·blob이 아니면 null */
function siteOfUrl(url: string): string | null {
  try {
    const parsed = new URL(url.startsWith('blob:') ? url.slice(5) : url);
    return /^https?:$/.test(parsed.protocol) ? siteOf(parsed.hostname) : null;
  } catch {
    return null;
  }
}

/** 틀의 사이트. about:blank 같은 틀은 부모를 따른다. 알 수 없으면(data: 등) null */
function frameSite(frame: Frame): string | null {
  for (let at: Frame | null = frame; at; at = at.parentFrame()) {
    const url = at.url();
    if (url === '' || url.startsWith('about:')) continue;
    return siteOfUrl(url);
  }
  return null;
}

export async function installNetworkGuard(context: BrowserContext, options: NetworkGuardOptions): Promise<NetworkGuard> {
  const resolve = options.resolve ?? systemResolve;
  const now = options.now ?? Date.now;
  const timeout = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fake = options.siteHandler !== undefined || options.routes !== undefined;
  const dnsCache = new Map<string, { address: string | null; at: number }>();
  const isPrivate = options.isPrivateAddress ?? isPrivateAddress;
  const upstream = options.upstream ?? createPinnedFetch({ timeoutMs: timeout, isPrivate });
  const pending = new WeakMap<Page, number>();
  const redirected = new WeakMap<Page, Map<string, string>>();
  /** 브라우저가 보낸 이름(User-Agent). 웹소켓 핸드셰이크에 그대로 붙인다 */
  let userAgent: string | null = null;

  const report = (event: RequestEvent) => options.onRequest?.(event);

  /**
   * 1. 내부망·스킴 검사와 이름 풀이 검사. 통과하면 이을 IP를 준다(가짜 사이트 모드에서도 같다).
   * 바깥 가져오기는 이 IP로만 잇는다. 이름을 다시 풀면 그사이 답이 바뀔 수 있어서다(검수 지적 3).
   */
  async function checkHost(url: string): Promise<string | null> {
    const cls = classifyUrl(url);
    if (cls === 'scheme' || cls === 'private-address' || cls === 'bad-url') return null;
    // 로그인 호스트 같은 뜻 검사는 여기서 하지 않는다. 내부망만 본다
    const host = new URL(url).hostname.toLowerCase().replace(/^\[(.*)\]$/, '$1');
    if (isIP(host)) return isPrivate(host) ? null : host;
    const hit = dnsCache.get(host);
    if (hit && now() - hit.at < RESOLVE_CACHE_MS) return hit.address;
    let address: string | null = null;
    try {
      const addresses = await resolve(host);
      if (addresses.length > 0 && !addresses.some((ip) => isPrivate(ip))) address = addresses[0] ?? null;
    } catch {
      address = null;
    }
    dnsCache.set(host, { address, at: now() });
    return address;
  }

  const allowedHost = async (url: string): Promise<boolean> => (await checkHost(url)) !== null;

  function answerFake(url: string, method: string, headers: Record<string, string>): RouteResponse | null {
    if (options.siteHandler) {
      const answer = options.siteHandler({ url, method, headers });
      if (answer) return answer;
    }
    return options.routes ? findRoute(options.routes, url) : null;
  }

  function noteRedirect(page: Page | null, mainFrame: boolean, from: string, to: string): void {
    if (!page || !mainFrame) return;
    let map = redirected.get(page);
    if (!map) {
      map = new Map();
      redirected.set(page, map);
    }
    if (from === to) map.delete(from);
    else map.set(from, to);
  }

  /** 가짜 사이트 모드의 요청 하나. 쿠키는 처음 요청의 것에 같은 출처 응답이 심은 것을 더한다 */
  function fakeHop(headers: Record<string, string>): Hop {
    let cookie = headerOf(headers, 'cookie') ?? '';
    return async (target, hopMethod) => {
      const answer = answerFake(target, hopMethod, { ...headers, cookie });
      if (!answer) return null;
      const out: [string, string][] = [];
      for (const [name, value] of Object.entries(answer.headers)) {
        if (name.toLowerCase() === 'set-cookie') cookie = mergeCookie(cookie, value);
        out.push([name, value]);
      }
      const body = typeof answer.body === 'string' ? Buffer.from(answer.body) : Buffer.from(answer.body);
      return { status: answer.status, headers: out, body };
    };
  }

  /**
   * 바깥 네트워크 모드의 요청 하나. 검사한 IP로만 잇는다.
   * 쿠키는 브라우저 문맥에서 꺼내 붙인다. 다른 사이트에서 보낸 요청이면 SameSite를 따른다.
   * 같은 출처 안의 넘기기에서는 앞 응답이 심은 쿠키를 더한다.
   */
  function realHop(request: Request, headers: Record<string, string>, body: Buffer | null): Hop {
    let jarAdds = '';
    return async (target, hopMethod, first) => {
      const address = await checkHost(target);
      if (address === null) throw new Error('private-address');
      const hopHeaders = first ? { ...headers } : withoutBodyHeaders(headers);
      let cookie = headerOf(hopHeaders, 'cookie');
      if (cookie === null) cookie = await cookieHeaderFor(context, request, target, hopHeaders);
      if (jarAdds) cookie = mergeCookie(cookie, jarAdds);
      for (const key of Object.keys(hopHeaders)) if (key.toLowerCase() === 'cookie') delete hopHeaders[key];
      if (cookie) hopHeaders['cookie'] = cookie;
      const answer = await upstream({ url: target, method: hopMethod, headers: hopHeaders, body: first ? body : null, address });
      for (const [name, value] of answer.headers) if (name.toLowerCase() === 'set-cookie') jarAdds = jarAdds ? `${jarAdds}\n${value}` : value;
      return answer;
    };
  }

  async function handleRoute(route: Route, request: Request): Promise<void> {
    const url = request.url();
    const method = request.method().toUpperCase();
    const resourceType = request.resourceType();
    const isDocument = resourceType === 'document';
    const nonGet = method !== 'GET' && method !== 'HEAD';
    const page = pageOf(request);
    let mainFrame = false;
    try {
      mainFrame = isDocument && page !== null && request.frame() === page.mainFrame();
    } catch {
      mainFrame = false;
    }
    const abort = async (why: string) => {
      report({ url, method, resourceType, outcome: 'aborted', why });
      if (mainFrame && page && why !== 'final-step' && !why.startsWith('limit:')) options.onBlocked?.(page, url, why);
      await route.abort('blockedbyclient').catch(() => {});
    };

    if (mainFrame && page) pending.set(page, (pending.get(page) ?? 0) + 1);
    try {
      // 1. 내부망
      if (!(await allowedHost(url))) return await abort('private-address');

      // 3. AI 동작 중 마지막 단계
      const acting = page !== null && options.isAiActing(page);
      const finalStep = (target: string, post: boolean) =>
        classifyUrl(target) === 'final-step' || (post && isFinalStepRequest(target));
      // 아이콘만 있는 버튼을 누른 동작이면 GET이 아닌 요청을 모두 마지막 단계로 본다
      const strict = acting && nonGet && (options.isStrictAction?.(page) ?? false);
      // AI 동작이 끝난 뒤에도 잠시 지켜본다. 사람이 누르면 지켜보기가 끝난다
      const guarded = () => acting || (page !== null && (options.watchFinalStep?.(page) ?? false));
      if (page && (isDocument || nonGet) && (strict || (finalStep(url, nonGet) && guarded()))) {
        options.onFinalStepHit(page, url);
        return await abort('final-step');
      }

      // 4. AI 동작 중 탭 이동은 사이트 간격
      if (acting && mainFrame) {
        const slot = await options.limiter.acquire(new URL(url).hostname);
        if (!slot.ok) {
          options.onLimited(page, url, slot.reason);
          return await abort(`limit:${slot.reason}`);
        }
      }

      // 넘길 곳 검사. 넘긴 뒤는 GET이라 긴 경로만 본다
      let blockedWhy = 'redirect-blocked';
      const allowTarget = async (target: string): Promise<boolean> => {
        if (!(await allowedHost(target))) return false;
        if (isDocument && page && finalStep(target, false) && guarded()) {
          options.onFinalStepHit(page, target);
          blockedWhy = 'final-step';
          return false;
        }
        return true;
      };

      // 넘기기를 따라간다. 같은 출처 안에서만 따라가고 끝 응답으로 답한다.
      // 다른 출처로 넘기면 그 내용을 가져오지 않는다. 처음 주소의 내용으로 남의 출처 응답을 주면
      // 페이지가 다른 사이트의 글을 읽을 수 있기 때문이다.
      //  - 문서 요청: 넘길 곳을 검사한 뒤, 그곳으로 옮기는 짧은 페이지로 답한다. 브라우저가 새로 요청하므로
      //    다음 요청도 이 검사를 다시 거친다(fulfill로 3xx를 주면 다음 요청을 가로채지 못한다).
      //  - 그 밖(fetch, 그림, 스크립트 등): 끊는다.
      const origin = new URL(url).origin;
      const requestHeaders = await request.allHeaders();
      userAgent ??= headerOf(requestHeaders, 'user-agent');
      const requestBody = request.postDataBuffer();
      const hopOf = fake
        ? fakeHop(requestHeaders)
        : realHop(request, requestHeaders, requestBody);
      let current = url;
      let currentMethod = method;
      const setCookies: string[] = [];
      for (let hop = 0; ; hop++) {
        const answer = await hopOf(current, currentMethod, hop === 0);
        if (!answer) return await abort('missing');
        for (const [name, value] of answer.headers) {
          // 따라가는 응답은 모두 처음 주소와 같은 출처다
          if (name.toLowerCase() === 'set-cookie') setCookies.push(...value.split('\n'));
        }
        const location = answer.headers.find(([name]) => name.toLowerCase() === 'location')?.[1] ?? null;
        if (answer.status >= 300 && answer.status < 400 && location !== null) {
          if (hop >= MAX_REDIRECTS) return await abort('too-many-redirects');
          if (nonGet && (answer.status === 307 || answer.status === 308)) return await abort('method-redirect');
          let target: string;
          try {
            target = new URL(location, current).toString();
          } catch {
            return await abort('bad-location');
          }
          if (!(await allowTarget(target))) return await abort(blockedWhy);
          if (new URL(target).origin !== origin) {
            if (!isDocument) return await abort('cross-origin-redirect');
            noteRedirect(page, mainFrame, url, url);
            report({ url, method, resourceType, outcome: fake ? 'fulfilled' : 'continued', why: 'cross-origin-redirect' });
            const headers: Record<string, string> = {
              'content-type': 'text/html; charset=utf-8',
              'cache-control': 'no-store',
            };
            if (setCookies.length > 0) headers['set-cookie'] = setCookies.join('\n');
            return await route.fulfill({ status: 200, headers, body: bridgePage(target) });
          }
          current = target;
          currentMethod = 'GET';
          continue;
        }
        const outHeaders: Record<string, string> = {};
        for (const [name, value] of answer.headers) {
          const key = name.toLowerCase();
          if (key === 'set-cookie' || key === 'location' || DROP_RESPONSE_HEADERS.has(key)) continue;
          outHeaders[key] = outHeaders[key] === undefined ? value : `${outHeaders[key]}, ${value}`;
        }
        if (setCookies.length > 0) outHeaders['set-cookie'] = setCookies.join('\n');
        if (isDocument) noteRedirect(page, mainFrame, url, current);
        report({ url, method, resourceType, outcome: fake ? 'fulfilled' : 'continued' });
        return await route.fulfill({ status: answer.status, headers: outHeaders, body: answer.body });
      }
    } catch {
      // 문맥이 닫히는 중이거나 가져오기가 실패했다
      report({ url, method, resourceType, outcome: 'aborted', why: 'failed' });
      await route.abort('failed').catch(() => {});
    } finally {
      if (mainFrame && page) pending.set(page, Math.max(0, (pending.get(page) ?? 1) - 1));
    }
  }

  await context.route('**/*', handleRoute);

  /**
   * 웹소켓 핸드셰이크 머리글. 브라우저처럼 출처와 쿠키를 붙인다.
   * Playwright는 웹소켓을 연 틀을 알려 주지 않아 출처는 탭 주소의 것으로 한다. 그래서 탭 안에 다른 사이트의
   * 틀이 있으면 쿠키를 붙이지 않는다(그 틀이 탭 출처를 빌려 로그인 웹소켓을 여는 일을 막는다).
   * 다른 사이트로 가는 웹소켓에는 SameSite=None 쿠키만 붙인다.
   */
  async function socketHeaders(page: Page, url: string): Promise<Record<string, string>> {
    const headers: Record<string, string> = {};
    if (userAgent) headers['user-agent'] = userAgent;
    const top = page.url();
    const topSite = siteOfUrl(top);
    if (topSite === null) return headers;
    headers['origin'] = new URL(top.startsWith('blob:') ? top.slice(5) : top).origin;
    if (page.frames().some((frame) => frameSite(frame) !== topSite)) return headers;
    const httpUrl = url.replace(/^ws/i, 'http');
    const crossSite = siteOfUrl(httpUrl) !== topSite;
    const cookie = (await context.cookies(httpUrl))
      .filter((c) => !crossSite || c.sameSite === 'None')
      .map((c) => `${c.name}=${c.value}`)
      .join('; ');
    if (cookie) headers['cookie'] = cookie;
    return headers;
  }

  // 공간이 없는 페이지의 웹소켓은 끊는다. 공간의 페이지는 routeSocketsOf로 건 처리가 먼저 받는다
  await context.routeWebSocket(/.*/, async (ws) => {
    report({ url: maskSecretText(ws.url()), method: 'GET', resourceType: 'websocket', outcome: 'aborted', why: 'no-space' });
    await ws.close({ code: 1008, reason: 'blocked' }).catch(() => {});
  });
  // 흉내 웹소켓의 직접 잇기를 막는다. 흉내 스크립트 다음에 돈다
  await context.addInitScript(SOCKET_HARDEN_JS);

  const socketOptions = {
    fake,
    ...(options.socketHandler ? { socketHandler: options.socketHandler } : {}),
    checkHost,
    isPrivate,
    limiter: options.limiter,
    isAiActing: options.isAiActing,
    allowFrame: (page: Page, url: string, text: string) => options.allowSocketFrame?.(page, url, text) ?? true,
    headers: socketHeaders,
    report,
    timeoutMs: timeout,
  };

  return {
    pendingNavigations: (page) => pending.get(page) ?? 0,
    finalUrlOf: (page, url) => redirected.get(page)?.get(url) ?? url,
    routeSocketsOf: (page) => page.routeWebSocket(/.*/, (ws) => handleWebSocket(ws, page, socketOptions)),
  };
}
