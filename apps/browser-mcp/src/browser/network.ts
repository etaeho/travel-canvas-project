// 모든 요청 검사(04의 5-1절). 끌 수 없다.
// 1. 모든 요청: 내부망·스킴 검사와 이름 풀이 검사(30초 기억). 사람이 연 요청도 같다.
// 2. 넘기기는 직접 따라가며 넘길 곳마다 1을 다시 한다. route.continue()는 쓰지 않는다.
//    (route.fulfill로 3xx를 주면 Chromium은 넘긴 곳 요청을 가로채기에 넘기지 않고 바로 보낸다. 2026-12-15 확인)
//    같은 출처 안에서만 따라간다. 다른 출처로 넘기면 문서 요청은 옮기는 짧은 페이지로 답하고(브라우저가
//    새로 요청해 다시 검사받는다), 그 밖의 요청은 끊는다. 남의 출처 응답을 처음 주소의 내용으로 주지 않는다.
// 3. AI 동작 중인 공간의 문서 요청과 GET이 아닌 요청은 마지막 단계 주소를 더 본다. 걸리면 끊는다.
// 4. AI 동작 중인 공간의 탭 문서 요청은 사이트 간격을 거친다. 사람이 연 이동은 세지 않는다.
// 5. 웹소켓은 1만 본다. 가짜 사이트 모드에서는 잇지 않는다.
// 6. 가짜 사이트 모드에서는 대응표에 있는 것만 답하고 나머지는 끊는다.
import { lookup } from 'node:dns/promises';
import type { BrowserContext, Page, Request, Route } from 'playwright';
import {
  checkFinalStep,
  checkResolvedHost,
  classifyUrl,
  findRoute,
  type RateLimiter,
  type Resolve,
  type RouteResponse,
  type RouteTable,
} from '@needed/browser-core';
import type { FakeSiteHandler, RequestEvent, UpstreamFetch, UpstreamResponse } from '../deps';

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
  /** 이름 → IP. 기본은 운영체제의 이름 풀이 */
  resolve?: Resolve;
  limiter: RateLimiter;
  /** 이 페이지의 공간이 AI 동작 중인가 */
  isAiActing(page: Page): boolean;
  /** AI 동작 중 마지막 단계 요청을 끊었다 */
  onFinalStepHit(page: Page, url: string): void;
  /** AI 동작 중 사이트 간격·하루 한도·쉬는 사이트로 이동을 끊었다 */
  onLimited(page: Page, url: string, reason: LimitReason): void;
  /** 탭 문서 요청을 내부망·넘기기 검사·대응표 없음으로 끊었다(마지막 단계·간격 말고) */
  onBlocked?(page: Page, url: string, why: string): void;
  onRequest?: (event: RequestEvent) => void;
  /** 바깥 가져오기를 바꾼다(시험 전용) */
  upstream?: UpstreamFetch;
  now?: () => number;
  timeoutMs?: number;
}

export interface NetworkGuard {
  /** 처리 중인 탭 문서 요청 수. 동작 뒤 가라앉기를 기다리는 데 쓴다 */
  pendingNavigations(page: Page): number;
  /** 넘기기를 직접 따라가 답했으면 실제 주소. 아니면 그대로 */
  finalUrlOf(page: Page, url: string): string;
}

/** 운영체제의 이름 풀이 */
const systemResolve: Resolve = async (host) => (await lookup(host, { all: true, verbatim: true })).map((a) => a.address);

/** GET이 아닌 요청이 마지막 단계인가. 폼 보내기와 같은 기준(짧은 마디, 보내기 마디, 가입·로그아웃) */
function isFinalStepPost(url: string): boolean {
  const check = checkFinalStep({
    tag: 'button',
    type: 'submit',
    role: null,
    name: null,
    id: null,
    placeholder: null,
    autocomplete: null,
    ariaLabel: null,
    ref: null,
    text: '',
    value: null,
    title: null,
    href: null,
    x: 0,
    y: 0,
    form: { role: null, action: url, method: 'post', inputs: [] },
  });
  return check.final;
}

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

export async function installNetworkGuard(context: BrowserContext, options: NetworkGuardOptions): Promise<NetworkGuard> {
  const resolve = options.resolve ?? systemResolve;
  const now = options.now ?? Date.now;
  const timeout = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fake = options.siteHandler !== undefined || options.routes !== undefined;
  const dnsCache = new Map<string, { ok: boolean; at: number }>();
  const pending = new WeakMap<Page, number>();
  const redirected = new WeakMap<Page, Map<string, string>>();

  const report = (event: RequestEvent) => options.onRequest?.(event);

  /** 1. 내부망·스킴 검사와 이름 풀이 검사 */
  async function allowedHost(url: string): Promise<boolean> {
    const cls = classifyUrl(url);
    if (cls === 'scheme' || cls === 'private-address' || cls === 'bad-url') return false;
    const host = new URL(url).hostname.toLowerCase();
    const hit = dnsCache.get(host);
    if (hit && now() - hit.at < RESOLVE_CACHE_MS) return hit.ok;
    const check = await checkResolvedHost(host, resolve);
    // 로그인 호스트 같은 뜻 검사는 여기서 하지 않는다. 내부망만 본다
    const ok = check.ok || check.reason === 'blocked-host' || check.reason === 'blocked-path';
    dnsCache.set(host, { ok, at: now() });
    return ok;
  }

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

  /** 바깥 네트워크 모드의 요청 하나 */
  function realHop(route: Route, headers: Record<string, string>, body: Buffer | null): Hop {
    return async (target, hopMethod, first) => {
      if (options.upstream) {
        const hopHeaders = first ? { ...headers } : withoutBodyHeaders(headers);
        return options.upstream({ url: target, method: hopMethod, headers: hopHeaders, body: first ? body : null, address: '' });
      }
      const response = first
        ? await route.fetch({ maxRedirects: 0, timeout })
        : await context.request.fetch(target, { method: 'GET', maxRedirects: 0, timeout });
      try {
        return { status: response.status(), headers: response.headersArray().map((h) => [h.name, h.value]), body: await response.body() };
      } finally {
        await response.dispose().catch(() => {});
      }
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
        classifyUrl(target) === 'final-step' || (post && isFinalStepPost(target));
      if (acting && (isDocument || nonGet) && finalStep(url, nonGet)) {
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
        if (acting && isDocument && page && finalStep(target, false)) {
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
      const requestBody = request.postDataBuffer();
      const hopOf = fake
        ? fakeHop(requestHeaders)
        : realHop(route, requestHeaders, requestBody);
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

  // 5. 웹소켓은 요청 가로채기를 거치지 않는다. 내부망이 아니면 잇는다
  await context.routeWebSocket(/.*/, async (ws) => {
    const url = ws.url();
    const httpUrl = url.replace(/^ws(s?):/i, 'http$1:');
    const ok = !fake && (await allowedHost(httpUrl).catch(() => false));
    report({ url, method: 'GET', resourceType: 'websocket', outcome: ok ? 'continued' : 'aborted', why: ok ? undefined : fake ? 'missing' : 'private-address' });
    if (ok) ws.connectToServer();
    else await ws.close({ code: 1008, reason: 'blocked' }).catch(() => {});
  });

  return {
    pendingNavigations: (page) => pending.get(page) ?? 0,
    finalUrlOf: (page, url) => redirected.get(page)?.get(url) ?? url,
  };
}
