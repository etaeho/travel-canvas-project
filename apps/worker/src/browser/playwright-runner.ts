// 서버의 Playwright + Chromium 실행기(04의 6절, 6-5절).
// Chromium 하나를 띄우고 AI마다 새 문맥을 연다. 쿠키·저장소는 문맥마다 따로다.
// 브라우저 정보를 꾸미거나, 프록시·IP를 바꾸는 설정은 넣지 않는다.
import { lookup } from 'node:dns/promises';
import {
  chromium,
  type APIResponse,
  type Browser,
  type BrowserContext,
  type Page,
  type Request,
  type Route,
} from 'playwright';
import { checkResolvedHost, checkUrl, type Resolve } from '../guard/url-guard';
import { fetchFollowingRedirects, type FetchedResponse } from './live-fetch';
import { resolveRoute } from './routes';
import {
  ContextClosedError,
  NAVIGATION_TIMEOUT_MS,
  THUMBNAIL_QUALITY,
  THUMBNAIL_WIDTH,
  VIEWPORT,
  type BrowserAction,
  type BrowserContextHandle,
  type BrowserRunner,
  type ElementInfo,
  type NavigationGuard,
  type RawActionResult,
  type RequestEvent,
  type RouteTable,
} from './runner';
import { NEEDED_BOT_TOKEN, withNeededBot } from './user-agent';

export interface PlaywrightRunnerOptions {
  /** 저장 페이지. 주면 바깥 네트워크로 나가지 않는다. 대응표에 없는 주소는 모두 끊는다 */
  routes?: RouteTable;
  /** User-Agent 끝에 붙일 말. 기본 'NeededBot/0.1' */
  userAgentSuffix?: string;
  /** 요청 하나를 처리할 때마다 부른다(시험용) */
  onRequest?: (event: RequestEvent) => void;
  navigationTimeoutMs?: number;
  /** 이름 → IP. 바깥 네트워크 모드에서 가져오기 전마다 부른다. 기본은 운영체제의 이름 풀이(dns.lookup) */
  resolve?: Resolve;
  /**
   * 시험 전용. 이 호스트는 내부망 검사(IP 모양, 이름 풀이)를 건너뛴다. 127.0.0.1 시험 서버에 쓴다.
   * 문서 요청의 주소 검사(setNavigationGuard)는 그대로 거친다. vitest 밖에서 주면 실행기를 만들지 않는다.
   */
  unsafeTestAllowHosts?: readonly string[];
}

export interface PlaywrightContextHandle extends BrowserContextHandle {
  /** 열려 있는 탭 수. 팝업을 닫는지 시험에서 본다 */
  pageCount(): number;
}

export interface PlaywrightRunner extends BrowserRunner {
  openContext(opts: { agentId: string; signal: AbortSignal }): Promise<PlaywrightContextHandle>;
}

/** 검사 함수를 받기 전 기본값. 주소 검사(04의 6-2절)와 같은 기준 */
const defaultGuard: NavigationGuard = (url) => checkUrl(url).ok;

/** 하위 요청(그림, 스크립트 등)도 내부망으로는 보내지 않는다 */
function isInternalUrl(url: string): boolean {
  const check = checkUrl(url);
  return !check.ok && (check.reason === 'private-address' || check.reason === 'scheme' || check.reason === 'bad-url');
}

/** 운영체제의 이름 풀이. IPv4·IPv6 주소를 모두 받는다 */
const systemResolve: Resolve = async (host) => (await lookup(host, { all: true, verbatim: true })).map((a) => a.address);

/** 이름 풀이 결과를 잠깐 기억한다. 같은 페이지의 하위 요청마다 다시 풀지 않게 */
const RESOLVE_CACHE_MS = 30_000;

/** 내부망으로 가는 주소인가: 주소 모양과 이름 풀이 결과를 함께 본다 */
export type HostCheck = (url: string) => Promise<boolean>;

function createHostCheck(resolve: Resolve, testAllow: ReadonlySet<string>): HostCheck {
  const cache = new Map<string, { ok: boolean; at: number }>();
  return async (url) => {
    let host: string;
    try {
      host = new URL(url).hostname.toLowerCase();
    } catch {
      return false;
    }
    if (testAllow.has(host)) return true;
    if (isInternalUrl(url)) return false;
    const hit = cache.get(host);
    if (hit && Date.now() - hit.at < RESOLVE_CACHE_MS) return hit.ok;
    const check = await checkResolvedHost(host, resolve);
    // 로그인 호스트 같은 주소 검사는 문서 요청에서 따로 한다. 여기서는 내부망만 본다
    const ok = check.ok || check.reason === 'blocked-host' || check.reason === 'blocked-path';
    cache.set(host, { ok, at: Date.now() });
    return ok;
  };
}

export function createPlaywrightRunner(options: PlaywrightRunnerOptions = {}): PlaywrightRunner {
  const suffix = options.userAgentSuffix ?? NEEDED_BOT_TOKEN;
  const timeout = options.navigationTimeoutMs ?? NAVIGATION_TIMEOUT_MS;
  const handles = new Set<PlaywrightContextHandle>();
  const testAllow = new Set((options.unsafeTestAllowHosts ?? []).map((h) => h.toLowerCase()));
  if (testAllow.size > 0 && process.env.VITEST !== 'true') {
    throw new Error('unsafeTestAllowHosts는 시험에서만 쓴다');
  }
  const hostCheck = createHostCheck(options.resolve ?? systemResolve, testAllow);
  let launching: Promise<{ browser: Browser; userAgent: string }> | null = null;
  let closed = false;

  function launch() {
    launching ??= (async () => {
      const browser = await chromium.launch();
      // 기본 User-Agent를 브라우저에게서 받아 끝에 표시만 붙인다
      const session = await browser.newBrowserCDPSession();
      const version = (await session.send('Browser.getVersion')) as { userAgent: string };
      await session.detach();
      return { browser, userAgent: withNeededBot(version.userAgent, suffix) };
    })();
    return launching;
  }

  return {
    async openContext({ agentId, signal }) {
      if (closed) throw new Error('실행기가 닫혔습니다');
      signal.throwIfAborted();
      const { browser, userAgent } = await launch();
      const context = await browser.newContext({
        userAgent,
        locale: 'ko-KR',
        timezoneId: 'Asia/Seoul',
        viewport: { ...VIEWPORT },
        acceptDownloads: false,
        permissions: [],
        // 서비스 워커는 요청 가로채기를 거치지 않고 요청을 보낼 수 있다
        serviceWorkers: 'block',
      });
      const handle = await openHandle({
        agentId,
        context,
        routes: options.routes ?? null,
        onRequest: options.onRequest,
        timeout,
        hostCheck,
        userAgent,
      });
      handles.add(handle);
      const onAbort = () => void handle.close();
      signal.addEventListener('abort', onAbort, { once: true });
      const close = handle.close.bind(handle);
      handle.close = async () => {
        signal.removeEventListener('abort', onAbort);
        handles.delete(handle);
        await close();
      };
      if (signal.aborted) {
        await handle.close();
        signal.throwIfAborted();
      }
      return handle;
    },

    async close() {
      closed = true;
      await Promise.all([...handles].map((h) => h.close()));
      if (launching) {
        const { browser } = await launching;
        await browser.close();
      }
    },
  };
}

interface HandleOptions {
  agentId: string;
  context: BrowserContext;
  routes: RouteTable | null;
  onRequest: ((event: RequestEvent) => void) | undefined;
  timeout: number;
  hostCheck: HostCheck;
  userAgent: string;
}

async function openHandle({ agentId, context, routes, onRequest, timeout, hostCheck, userAgent }: HandleOptions): Promise<PlaywrightContextHandle> {
  let guard: NavigationGuard = defaultGuard;
  let closed = false;
  /** 이 문맥의 탭. 탭을 만들기 전에 가로채기를 걸어야 해서 처음에는 null */
  let mainPage: Page | null = null;
  /** 검색 폼 보내기 동작을 하는 동안만 참. 그때만 탭의 POST 문서 요청을 허용한다 */
  let allowFormPost = false;
  /** 처리 중인 탭 이동 요청 수. 누르기 뒤 이동이 끝날 때까지 기다리는 데 쓴다 */
  let pendingMainNavigations = 0;
  let lastStatus: number | null = null;
  /** 지난 동작 결과를 낸 뒤 끊은 문서 요청과 내려받기 */
  let blockedNavigations: string[] = [];
  let blockedDownloads: string[] = [];
  /** 3xx를 직접 따라간 경우: 처음 주소 → 실제 주소 */
  const redirectedTo = new Map<string, string>();

  const report = (request: Request, outcome: RequestEvent['outcome']) =>
    onRequest?.({ url: request.url(), resourceType: request.resourceType(), outcome });

  const isMainFrame = (request: Request) => {
    try {
      return mainPage !== null && request.frame() === mainPage.mainFrame();
    } catch {
      return false; // 서비스 워커 등 틀이 없는 요청
    }
  };

  const abortDocument = async (route: Route, request: Request, blockedUrl: string | null) => {
    if (blockedUrl !== null) blockedNavigations.push(blockedUrl);
    report(request, 'aborted');
    await route.abort('aborted');
  };

  /** 넘기기를 따라가지 않고 가져온 응답 */
  const fetched = async (response: Promise<APIResponse>): Promise<FetchedResponse<APIResponse>> => {
    const r = await response;
    return { status: r.status(), location: r.headers()['location'] ?? null, raw: r, dispose: () => r.dispose() };
  };

  async function handleRoute(route: Route, request: Request) {
    const url = request.url();
    const isDocument = request.resourceType() === 'document';
    const mainFrame = isDocument && isMainFrame(request);
    const method = request.method().toUpperCase();
    const nonGet = method !== 'GET' && method !== 'HEAD';
    if (mainFrame) pendingMainNavigations += 1;
    try {
      // GET이 아닌 요청(POST 폼, fetch·XHR, 비컨)은 끊는다. 검색 폼 보내기로 탭이 옮겨 가는 것만 허용
      if (nonGet && !(mainFrame && allowFormPost)) {
        return await abortDocument(route, request, isDocument ? url : null);
      }
      if (isDocument && !(await guard(url, { mainFrame, redirectFrom: null }))) {
        return await abortDocument(route, request, url);
      }
      if (routes) {
        // 저장 페이지 모드: 대응표에 있으면 답하고, 없으면 끊는다
        const outcome = await resolveRoute(routes, url, isDocument ? (next) => guard(next, { mainFrame, redirectFrom: url }) : () => true);
        if (outcome.kind === 'blocked') {
          blockedNavigations.push(outcome.blockedUrl);
          report(request, 'aborted');
          return await route.abort('aborted');
        }
        if (outcome.kind === 'missing') {
          report(request, 'aborted');
          return await route.abort('aborted');
        }
        if (outcome.finalUrl !== url) redirectedTo.set(url, outcome.finalUrl);
        report(request, 'fulfilled');
        const { status, headers, body } = outcome.response;
        return await route.fulfill({ status, headers, body: typeof body === 'string' ? body : Buffer.from(body) });
      }
      // 바깥 네트워크 모드. route.continue()는 3xx를 검사 없이 따라가므로 쓰지 않는다.
      // 서버가 직접 가져오고(넘기기 따라가지 않음), 넘긴 곳마다 검사한 뒤 따라간다.
      if (!(await hostCheck(url))) return await abortDocument(route, request, isDocument ? url : null);
      const outcome = await fetchFollowingRedirects(url, {
        nonGet,
        first: () => fetched(route.fetch({ maxRedirects: 0, timeout })),
        next: (target) =>
          fetched(context.request.fetch(target, { method: 'GET', maxRedirects: 0, timeout, headers: { 'user-agent': userAgent } })),
        allow: async (target, from) => {
          if (isDocument && !(await guard(target, { mainFrame, redirectFrom: from }))) return false;
          return hostCheck(target);
        },
      });
      if (outcome.kind === 'blocked') return await abortDocument(route, request, isDocument ? outcome.blockedUrl : null);
      if (outcome.kind === 'failed') return await abortDocument(route, request, null);
      if (isDocument && outcome.finalUrl !== url) redirectedTo.set(url, outcome.finalUrl);
      report(request, 'continued');
      return await route.fulfill({ response: outcome.response });
    } catch {
      // 문맥이 닫히는 중이거나 가져오기가 실패했다. 아직 끝나지 않은 요청이면 끊는다
      await route.abort('failed').catch(() => {});
    } finally {
      if (mainFrame) pendingMainNavigations -= 1;
    }
  }

  await context.route('**/*', handleRoute);
  // 웹소켓은 요청 가로채기를 거치지 않는다. 서버에 잇지 않고 바로 닫는다
  await context.routeWebSocket(/.*/, (ws) => {
    onRequest?.({ url: ws.url(), resourceType: 'websocket', outcome: 'aborted' });
    void ws.close({ code: 4403, reason: 'blocked' }).catch(() => {});
  });
  const page = await context.newPage();
  mainPage = page;
  page.setDefaultNavigationTimeout(timeout);
  page.setDefaultTimeout(timeout);

  // 팝업과 새 탭은 닫는다
  context.on('page', (other) => {
    if (other !== page) void other.close().catch(() => {});
  });
  page.on('download', (download) => {
    blockedDownloads.push(download.url());
    void download.cancel().catch(() => {});
  });
  page.on('response', (response) => {
    const request = response.request();
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) lastStatus = response.status();
  });

  const currentUrl = () => {
    const url = page.url();
    return redirectedTo.get(url) ?? url;
  };

  const ensureOpen = () => {
    if (closed || page.isClosed()) throw new ContextClosedError();
  };

  async function navigate(url: string): Promise<string | null> {
    try {
      const response = await page.goto(url, { waitUntil: 'load' });
      if (response) lastStatus = response.status();
      return null;
    } catch (error) {
      ensureOpen();
      return error instanceof Error ? (error.message.split('\n')[0] ?? error.message) : String(error);
    }
  }

  async function snapshot(withText: boolean): Promise<Pick<RawActionResult, 'html' | 'text'>> {
    const html = await settled(page, () => page.content());
    if (!withText) return { html };
    return { html, text: await settled(page, () => innerText(page)) };
  }

  const handle: PlaywrightContextHandle = {
    agentId,

    async perform(action: BrowserAction): Promise<RawActionResult> {
      ensureOpen();
      let error: string | null = null;
      let image: Uint8Array | undefined;
      try {
        switch (action.kind) {
          case 'navigate':
            error = await navigate(action.url);
            break;
          case 'click':
            allowFormPost = action.submitsForm === true;
            await page.mouse.click(action.x, action.y);
            await settle(page, () => pendingMainNavigations, timeout);
            break;
          case 'type':
            allowFormPost = action.submitsForm === true;
            await page.keyboard.type(action.text);
            await settle(page, () => pendingMainNavigations, timeout);
            break;
          case 'key':
            allowFormPost = action.submitsForm === true;
            await page.keyboard.press(action.key);
            await settle(page, () => pendingMainNavigations, timeout);
            break;
          case 'screenshot':
            // 창 크기 1280×800 그대로. Claude에게만 돌려주고 저장하지 않는다
            image = new Uint8Array(await page.screenshot({ type: 'jpeg', quality: 70 }));
            break;
          case 'read':
            break;
        }
      } catch (e) {
        ensureOpen();
        error = e instanceof Error ? (e.message.split('\n')[0] ?? e.message) : String(e);
      } finally {
        allowFormPost = false;
      }
      ensureOpen();
      const content = await snapshot(action.kind === 'read');
      const result: RawActionResult = {
        url: currentUrl(),
        status: lastStatus,
        ...content,
        ...(image ? { image } : {}),
        blockedNavigations,
        blockedDownloads,
        error,
      };
      blockedNavigations = [];
      blockedDownloads = [];
      return result;
    },

    async visibleText() {
      ensureOpen();
      return { url: currentUrl(), text: await settled(page, () => innerText(page)), status: lastStatus };
    },

    async thumbnail() {
      ensureOpen();
      // 화면 전체를 1/4로 줄여 찍는다(1280 → 320)
      const session = await context.newCDPSession(page);
      try {
        const scale = THUMBNAIL_WIDTH / VIEWPORT.width;
        const shot = (await session.send('Page.captureScreenshot', {
          format: 'jpeg',
          quality: THUMBNAIL_QUALITY,
          clip: { x: 0, y: 0, width: VIEWPORT.width, height: VIEWPORT.height, scale },
        })) as { data: string };
        return new Uint8Array(Buffer.from(shot.data, 'base64'));
      } finally {
        await session.detach().catch(() => {});
      }
    },

    setNavigationGuard(next) {
      guard = next;
    },

    async close() {
      if (closed) return;
      closed = true;
      await context.close().catch(() => {});
    },

    async elements() {
      ensureOpen();
      return settled(page, () => inspect<ElementInfo[]>(page, { mode: 'list' }));
    },

    async elementAt(x, y) {
      ensureOpen();
      return settled(page, () => inspect<ElementInfo | null>(page, { mode: 'point', x, y }));
    },

    async focusedElement() {
      ensureOpen();
      return settled(page, () => inspect<ElementInfo | null>(page, { mode: 'focused' }));
    },

    pageCount() {
      return context.pages().length;
    },
  };
  return handle;
}

/**
 * 끊긴 이동 뒤에는 브라우저가 오류 화면으로 바뀌는 중일 수 있다.
 * 그때는 바뀔 때까지 기다렸다가 다시 읽는다.
 */
async function settled<T>(page: Page, read: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await read();
    } catch (error) {
      if (attempt >= 4 || page.isClosed()) throw error;
      await page.waitForLoadState('load').catch(() => {});
      await new Promise((r) => setTimeout(r, 50));
    }
  }
}

/** 보이는 글. 서버 코드가 읽는다. AI의 자바스크립트 실행과 다르다 */
async function innerText(page: Page): Promise<string> {
  return page.evaluate<string>(VISIBLE_TEXT_JS);
}

/**
 * 누르기·입력 뒤 이동이 있으면 끝날 때까지 기다린다.
 * 이동 요청은 속도 제한 차례를 기다릴 수 있다. 그동안은 아직 옛 페이지라 그 요청이 끝날 때까지 본다.
 */
async function settle(page: Page, pending: () => number, timeoutMs: number): Promise<void> {
  await new Promise((r) => setTimeout(r, 150));
  const until = Date.now() + timeoutMs;
  let waited = false;
  while (pending() > 0 && Date.now() < until && !page.isClosed()) {
    waited = true;
    await new Promise((r) => setTimeout(r, 50));
  }
  if (waited) await new Promise((r) => setTimeout(r, 100));
  await page.waitForLoadState('load').catch(() => {});
}

async function inspect<T>(page: Page, arg: { mode: 'list' } | { mode: 'point'; x: number; y: number } | { mode: 'focused' }): Promise<T> {
  return page.evaluate<T>(`(${INSPECT_JS})(${JSON.stringify(arg)})`);
}

// 아래 두 스크립트는 서버 코드가 페이지를 읽는 데 쓴다. AI의 자바스크립트 실행과 다르다.
// 이 패키지의 tsconfig에는 DOM 타입이 없어 글로 넘긴다.

/**
 * 보이는 글. innerText에서 흰 바탕의 흰 글씨처럼 배경과 같은 색 글, 투명한 글,
 * 아주 작은 글을 뺀다. display:none은 innerText가 이미 뺀다.
 * 그 밖에 aria-hidden, 화면 밖(왼쪽·위쪽, 페이지 폭 너머), clip·clip-path로 잘린 글,
 * 크기가 없고 넘침을 숨긴 상자 안의 글도 뺀다. 스크롤하면 보이는 아래쪽 글은 남긴다.
 */
const VISIBLE_TEXT_JS = `(() => {
  const body = document.body;
  if (!body) return '';
  let text = body.innerText;
  const parse = (c) => {
    const m = /rgba?\\(([^)]+)\\)/.exec(c || '');
    if (!m) return null;
    const p = m[1].split(',').map((s) => parseFloat(s));
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  };
  const backgroundOf = (el) => {
    for (let e = el; e; e = e.parentElement) {
      const c = parse(getComputedStyle(e).backgroundColor);
      if (c && c.a > 0) return c;
    }
    return { r: 255, g: 255, b: 255, a: 1 };
  };
  const near = (a, b) => Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b) < 30;
  const pageWidth = Math.max(document.documentElement.scrollWidth, window.innerWidth);
  const offscreen = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return false;
    return r.right + window.scrollX <= 0 || r.bottom + window.scrollY <= 0 || r.left + window.scrollX >= pageWidth;
  };
  const clipped = (s) => {
    const cp = s.clipPath || '';
    if (/inset\\(\\s*(50|100)%|circle\\(\\s*0(px|%)?\\s*[a)]|ellipse\\(\\s*0(px|%)?\\s|polygon\\(\\s*(0(px|%)?\\s+0(px|%)?\\s*,?\\s*)+\\)/.test(cp)) return true;
    if (s.position === 'absolute' || s.position === 'fixed') {
      const m = /rect\\(([^)]*)\\)/.exec(s.clip || '');
      if (m) {
        const v = m[1].split(/[\\s,]+/).filter(Boolean).map((x) => parseFloat(x));
        if (v.length === 4 && v.every((x) => !isNaN(x)) && (v[2] - v[0] <= 1 || v[1] - v[3] <= 1)) return true;
      }
    }
    return false;
  };
  const tinyBox = (el, s) => {
    const over = [s.overflow, s.overflowX, s.overflowY].some((o) => o === 'hidden' || o === 'clip');
    if (!over) return false;
    const r = el.getBoundingClientRect();
    return r.width <= 1 || r.height <= 1;
  };
  const hiddenByAncestor = (el) => {
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      if ((e.getAttribute('aria-hidden') || '').toLowerCase() === 'true') return true;
      const s = getComputedStyle(e);
      if (clipped(s) || tinyBox(e, s)) return true;
    }
    return false;
  };
  for (const el of body.querySelectorAll('*')) {
    const own = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim() !== '');
    if (!own) continue;
    const s = getComputedStyle(el);
    const fg = parse(s.color);
    const hidden =
      (fg && (fg.a === 0 || near(fg, backgroundOf(el)))) ||
      parseFloat(s.opacity) === 0 ||
      parseFloat(s.fontSize) < 2 ||
      offscreen(el) ||
      hiddenByAncestor(el);
    if (!hidden) continue;
    const t = (el.innerText || '').trim();
    if (t) text = text.replace(t, '');
  }
  return text;
})()`;

/** 누를 수 있는 요소 목록, 좌표의 요소, 초점이 있는 요소 */
const INSPECT_JS = `(arg) => {
  const SEL = 'a[href],button,input,select,textarea,summary,label,[role=button],[role=link],[role=searchbox],[role=textbox],[onclick]';
  const attr = (el, n) => el.getAttribute(n);
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
  };
  const clean = (s) => (s || '').replace(/\\s+/g, ' ').trim().slice(0, 200);
  const inputInfo = (el) => ({
    tag: el.tagName.toLowerCase(),
    type: (attr(el, 'type') || '').toLowerCase() || null,
    role: attr(el, 'role'),
    name: attr(el, 'name'),
    id: el.id || null,
    placeholder: attr(el, 'placeholder'),
    autocomplete: attr(el, 'autocomplete'),
    ariaLabel: attr(el, 'aria-label'),
  });
  const all = Array.from(document.querySelectorAll(SEL)).filter(visible);
  const describe = (el) => {
    const r = el.getBoundingClientRect();
    const form = el.form || el.closest('form');
    const i = all.indexOf(el);
    return Object.assign(inputInfo(el), {
      ref: i >= 0 ? 'ref_' + (i + 1) : null,
      text: clean(el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' ? '' : el.innerText || el.textContent),
      value: el.tagName === 'INPUT' || el.tagName === 'BUTTON' ? attr(el, 'value') : null,
      title: attr(el, 'title'),
      href: el.tagName === 'A' ? el.href : null,
      x: Math.round(r.left + r.width / 2),
      y: Math.round(r.top + r.height / 2),
      form: form ? {
        role: attr(form, 'role'),
        action: form.action || null,
        method: (attr(form, 'method') || 'get').toLowerCase(),
        inputs: Array.from(form.querySelectorAll('input,textarea')).map(inputInfo),
      } : null,
    });
  };
  if (arg.mode === 'list') return all.map(describe);
  let el = arg.mode === 'focused' ? document.activeElement : document.elementFromPoint(arg.x, arg.y);
  if (!el || el === document.body || el === document.documentElement) return null;
  el = el.closest(SEL) || el;
  if (el.tagName === 'LABEL' && el.control) el = el.control;
  return describe(el);
}`;
