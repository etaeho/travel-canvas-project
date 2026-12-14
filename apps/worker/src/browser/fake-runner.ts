// 시험용 가짜 실행기. 브라우저 없이 대응표로 답한다. 경계는 Playwright 실행기와 같다.
// 보이는 글은 HTML에서 태그를 지워 흉내 낸다. 스크립트는 돌리지 않는다.
// 정확한 보이는 글이 필요한 시험은 Playwright 실행기를 쓴다.
import { checkUrl } from '../guard/url-guard';
import { resolveRoute } from './routes';
import {
  ContextClosedError,
  type BrowserAction,
  type BrowserContextHandle,
  type BrowserRunner,
  type NavigationGuard,
  type RawActionResult,
  type RequestEvent,
  type RouteTable,
} from './runner';

export interface FakeRunnerOptions {
  routes: RouteTable;
}

export interface FakeRunner extends BrowserRunner {
  /** 처리한 문서 요청. 바깥으로 나가는 요청은 없다 */
  readonly requests: readonly RequestEvent[];
  /** 지금 열려 있는 문맥 수 */
  openCount(): number;
}

/** 가짜 작은 사진. JPEG의 시작·끝 표시만 있다 */
const FAKE_JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x02, 0xff, 0xd9]);

export function createFakeRunner(options: FakeRunnerOptions): FakeRunner {
  const requests: RequestEvent[] = [];
  const open = new Set<BrowserContextHandle>();

  return {
    requests,
    openCount: () => open.size,

    async openContext({ agentId, signal }) {
      signal.throwIfAborted();
      const handle = createHandle(agentId, options.routes, requests, () => open.delete(handle));
      open.add(handle);
      signal.addEventListener('abort', () => void handle.close(), { once: true });
      return handle;
    },

    async close() {
      await Promise.all([...open].map((h) => h.close()));
    },
  };
}

function createHandle(
  agentId: string,
  routes: RouteTable,
  requests: RequestEvent[],
  onClose: () => void,
): BrowserContextHandle {
  let guard: NavigationGuard = (url) => checkUrl(url).ok;
  let closed = false;
  let page = { url: 'about:blank', status: null as number | null, html: '' };

  const ensureOpen = () => {
    if (closed) throw new ContextClosedError();
  };
  const record = (url: string, outcome: RequestEvent['outcome']) =>
    requests.push({ url, resourceType: 'document', outcome });

  async function navigate(url: string): Promise<Pick<RawActionResult, 'blockedNavigations' | 'error'>> {
    if (!(await guard(url))) {
      record(url, 'aborted');
      return { blockedNavigations: [url], error: '허용되지 않는 주소라 끊었습니다' };
    }
    const outcome = await resolveRoute(routes, url, guard);
    if (outcome.kind === 'blocked') {
      record(url, 'aborted');
      return { blockedNavigations: [outcome.blockedUrl], error: '허용되지 않는 주소로 넘겨져 끊었습니다' };
    }
    if (outcome.kind === 'missing') {
      record(url, 'aborted');
      return { blockedNavigations: [], error: '저장 페이지에 없는 주소입니다' };
    }
    record(url, 'fulfilled');
    const { body, status } = outcome.response;
    page = { url: outcome.finalUrl, status, html: typeof body === 'string' ? body : new TextDecoder().decode(body) };
    return { blockedNavigations: [], error: null };
  }

  return {
    agentId,

    async perform(action: BrowserAction): Promise<RawActionResult> {
      ensureOpen();
      const nav =
        action.kind === 'navigate'
          ? await navigate(action.url)
          : action.kind === 'read' || action.kind === 'screenshot'
            ? { blockedNavigations: [], error: null }
            : { blockedNavigations: [], error: '가짜 실행기는 누르기·입력을 하지 않습니다' };
      return {
        url: page.url,
        status: page.status,
        html: page.html,
        ...(action.kind === 'read' ? { text: visibleTextOf(page.html) } : {}),
        ...(action.kind === 'screenshot' ? { image: FAKE_JPEG.slice() } : {}),
        blockedNavigations: nav.blockedNavigations,
        blockedDownloads: [],
        error: nav.error,
      };
    },

    async visibleText() {
      ensureOpen();
      return { url: page.url, text: visibleTextOf(page.html), status: page.status };
    },

    async thumbnail() {
      ensureOpen();
      return FAKE_JPEG.slice();
    },

    // 화면 배치가 없어 누를 대상을 찾지 못한다. 누르기·입력 시험은 Playwright 실행기로 한다
    async elements() {
      ensureOpen();
      return [];
    },
    async elementAt() {
      ensureOpen();
      return null;
    },
    async focusedElement() {
      ensureOpen();
      return null;
    },

    setNavigationGuard(next) {
      guard = next;
    },

    async close() {
      if (closed) return;
      closed = true;
      onClose();
    },
  };
}

/** HTML에서 보이는 글을 흉내 낸다. 머리, 스크립트, 스타일, display:none 요소, 흰 바탕의 흰 글씨를 뺀다 */
export function visibleTextOf(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(head|script|style|noscript|template)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(\w+)\b[^>]*\bstyle\s*=\s*["'][^"']*display\s*:\s*none[^"']*["'][^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(\w+)\b[^>]*\shidden(?:\s|>|=)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    // 흰 바탕에 흰 글씨
    .replace(/<(\w+)\b[^>]*\bstyle\s*=\s*["'](?=[^"']*(?<![-\w])color\s*:\s*(?:#fff\b|#ffffff\b|white\b))(?=[^"']*background(?:-color)?\s*:\s*(?:#fff\b|#ffffff\b|white\b))[^"']*["'][^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr|section|article|header|footer|main)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}
