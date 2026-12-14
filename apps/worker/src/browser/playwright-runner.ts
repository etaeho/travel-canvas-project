// 서버의 Playwright + Chromium 실행기(04의 6절, 6-5절).
// Chromium 하나를 띄우고 AI마다 새 문맥을 연다. 쿠키·저장소는 문맥마다 따로다.
// 브라우저 정보를 꾸미거나, 프록시·IP를 바꾸는 설정은 넣지 않는다.
import { chromium, type Browser, type BrowserContext, type Page, type Request, type Route } from 'playwright';
import { checkUrl } from '../guard/url-guard';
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

export function createPlaywrightRunner(options: PlaywrightRunnerOptions = {}): PlaywrightRunner {
  const suffix = options.userAgentSuffix ?? NEEDED_BOT_TOKEN;
  const timeout = options.navigationTimeoutMs ?? NAVIGATION_TIMEOUT_MS;
  const handles = new Set<PlaywrightContextHandle>();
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
      });
      const handle = await openHandle(agentId, context, options.routes ?? null, options.onRequest, timeout);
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

async function openHandle(
  agentId: string,
  context: BrowserContext,
  routes: RouteTable | null,
  onRequest: ((event: RequestEvent) => void) | undefined,
  timeout: number,
): Promise<PlaywrightContextHandle> {
  let guard: NavigationGuard = defaultGuard;
  let closed = false;
  let lastStatus: number | null = null;
  /** 지난 동작 결과를 낸 뒤 끊은 문서 요청과 내려받기 */
  let blockedNavigations: string[] = [];
  let blockedDownloads: string[] = [];
  /** 3xx를 직접 따라간 경우: 처음 주소 → 실제 주소 */
  const redirectedTo = new Map<string, string>();

  const report = (request: Request, outcome: RequestEvent['outcome']) =>
    onRequest?.({ url: request.url(), resourceType: request.resourceType(), outcome });

  async function handleRoute(route: Route, request: Request) {
    const url = request.url();
    const isDocument = request.resourceType() === 'document';
    try {
      if (isDocument && !(await guard(url))) {
        blockedNavigations.push(url);
        report(request, 'aborted');
        return await route.abort('aborted');
      }
      if (routes) {
        // 저장 페이지 모드: 대응표에 있으면 답하고, 없으면 끊는다
        const outcome = await resolveRoute(routes, url, isDocument ? guard : () => true);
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
      if (!isDocument && isInternalUrl(url)) {
        report(request, 'aborted');
        return await route.abort('aborted');
      }
      report(request, 'continued');
      return await route.continue();
    } catch {
      // 문맥이 닫히는 중이면 이미 끝난 요청이다
    }
  }

  await context.route('**/*', handleRoute);
  const page = await context.newPage();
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
      if (action.kind === 'navigate') error = await navigate(action.url);
      ensureOpen();
      const content = await snapshot(action.kind === 'read');
      const result: RawActionResult = {
        url: currentUrl(),
        status: lastStatus,
        ...content,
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
  // 이 패키지의 tsconfig에는 DOM 타입이 없어 글로 넘긴다
  return page.evaluate<string>('document.body ? document.body.innerText : ""');
}
