// 동작 실행기(05의 4-3절). Claude가 보낸 브라우저 동작 하나를 검사하고, 실행기에 시키고, 결과를 만든다.
// 순서: ① 꺼 둔 구성원 ② 주소 검사·막힌 사이트 ③ 속도 제한 ④ 누르기 대상 ⑤ 입력 칸
//       ⑥ 실행(문서 요청은 실행기가 한 번 더 검사) ⑦ 차단 감지 ⑧ 보이는 글을 근거로 둔다.
// 앞 단계에서 걸리면 뒤로 가지 않는다. 거부도 예외가 아니라 결과로 돌려준다.
import { isSponsored, type BlockReason, type PageRecord } from '@needed/lookup';
import { detectBlock } from '../guard/block-detect';
import { siteOf, type RateLimiter } from '../guard/rate-limit';
import { checkUrl, type UrlCheck } from '../guard/url-guard';
import { kstIso } from '../time';
import { parseBrowserAction, type BrowserToolUse, type ParsedAction } from './actions';
import { checkClickTarget, isSearchForm, isSubmit } from './click-guard';
import { isSearchInput } from './input-guard';
import type { BrowserAction, BrowserContextHandle, ElementInfo, RawActionResult } from './runner';

export type ExecOutcome = 'done' | 'denied' | 'blocked' | 'error';

export interface ExecResult {
  toolUseId: string;
  /** 구성원 이름. 예: 'navigate' */
  member: string;
  outcome: ExecOutcome;
  /** 거부·막힘·오류의 까닭. 예: 'url:blocked-path', 'click:blocked-word:결제', 'block:captcha' */
  reason: string | null;
  /** Claude에게 돌려줄 말 */
  message: string;
  /** 동작 뒤 페이지 주소 */
  url: string | null;
  /** 화면 사진(screenshot일 때만). 저장하지 않는다 */
  image?: Uint8Array;
  /** 검색창에 친 검색어. 그 밖의 입력은 어디에도 남기지 않는다 */
  typedQuery?: string;
}

export interface ExecutorOptions {
  context: BrowserContextHandle;
  limiter: RateLimiter;
  /** 이번 알아보기에서 연 페이지. 근거 검사가 쓴다 */
  pages: Map<string, PageRecord>;
  /** 주소 검사. 기본 checkUrl */
  guard?: (url: string) => UrlCheck;
  onStep?: (action: BrowserToolUse, result: ExecResult) => void;
  signal?: AbortSignal;
  now?: () => Date;
  /** read_page가 돌려줄 글 길이 상한 */
  maxTextChars?: number;
}

export interface Executor {
  run(action: BrowserToolUse): Promise<ExecResult>;
  /** 이번 알아보기에서 막힌 호스트 */
  blockedHosts(): { host: string; reason: BlockReason }[];
}

const BLOCKED_NAV_NOTE = '허용되지 않는 페이지로 가려다 막혔습니다';
const DEFAULT_MAX_TEXT = 20_000;

const ROLE_NAMES: Record<string, string> = {
  a: '링크',
  button: '버튼',
  input: '입력칸',
  select: '고르기',
  textarea: '글칸',
  summary: '펼치기',
  label: '이름표',
};

export function createExecutor(options: ExecutorOptions): Executor {
  const { context, limiter, pages } = options;
  const guard = options.guard ?? checkUrl;
  const now = options.now ?? (() => new Date());
  const maxText = options.maxTextChars ?? DEFAULT_MAX_TEXT;
  const blocked = new Map<string, BlockReason>();
  /** navigate 동작이 이미 속도 제한 차례를 받았다. 그 동작의 첫 탭 이동 요청은 다시 세지 않는다 */
  let navigateSlotTaken = false;
  /** 이번 동작에서 속도 제한으로 끊은 이동의 까닭 */
  let rateDenied: string | null = null;

  // 페이지가 스스로 넘기는 이동, 누르기·Enter로 생긴 이동도 같은 기준으로 막는다.
  // 탭 자체가 옮겨 가는 이동은 속도 제한 차례를 받는다(하루 수에 센다).
  context.setNavigationGuard(async (url, info) => {
    if (!guard(url).ok) return false;
    const host = hostOf(url);
    if (host === null) return true;
    if (blocked.has(host) || limiter.isBlocked(host)) return false;
    if (!info?.mainFrame) return true;
    if (info.redirectFrom === null && navigateSlotTaken) {
      navigateSlotTaken = false;
      return true;
    }
    // 같은 사이트 안에서 넘기는 것은 한 페이지를 여는 일로 본다
    const from = info.redirectFrom === null ? null : hostOf(info.redirectFrom);
    if (from !== null && siteOf(from) === siteOf(host)) return true;
    const slot = await limiter.acquire(host, options.signal);
    if (!slot.ok) {
      rateDenied = slot.reason;
      return false;
    }
    return true;
  });

  function markBlocked(host: string, reason: BlockReason) {
    if (!blocked.has(host)) blocked.set(host, reason);
    limiter.markBlocked(host, reason);
  }

  const result = (
    use: BrowserToolUse,
    outcome: ExecOutcome,
    reason: string | null,
    message: string,
    extra: Partial<ExecResult> = {},
  ): ExecResult => ({ toolUseId: use.id, member: use.name, outcome, reason, message, url: null, ...extra });

  /** 이동이 있었을 수 있는 동작 뒤: 끊긴 이동, 오류, 차단 감지, 근거로 두기 */
  async function afterPage(use: BrowserToolUse, raw: RawActionResult, requestedUrl: string): Promise<ExecResult> {
    const notes: string[] = [];
    if (raw.blockedDownloads.length > 0) notes.push('내려받기는 하지 않습니다');

    if (raw.blockedNavigations.length > 0 && rateDenied !== null) {
      const message = rateDenied === 'daily-limit' ? '오늘 이 사이트에서 열 수 있는 페이지를 다 썼습니다. 다른 출처를 찾으세요.' : '이 사이트는 지금 열 수 없습니다.';
      return result(use, 'denied', `rate:${rateDenied}`, message, { url: raw.url });
    }

    if (raw.blockedNavigations.length > 0) {
      notes.unshift(BLOCKED_NAV_NOTE);
      // 로그인 페이지로 넘겨졌으면 그 사이트는 로그인 뒤에 있다(6-3절)
      for (const target of raw.blockedNavigations) {
        const login = detectBlock({ status: null, url: requestedUrl, finalUrl: target, text: '', html: '' });
        const host = hostOf(requestedUrl);
        if (login.blocked && login.reason === 'login-wall' && host !== null && guard(requestedUrl).ok) {
          markBlocked(host, 'login-wall');
          return result(use, 'blocked', 'block:login-wall', `${notes.join('. ')}. 이 사이트는 로그인을 요구해 막혔습니다. 다른 출처를 찾으세요.`, {
            url: raw.url,
          });
        }
      }
    }

    if (raw.error !== null) {
      const message = notes.length > 0 ? notes.join('. ') : `페이지를 열지 못했습니다: ${raw.error}`;
      return result(use, raw.blockedNavigations.length > 0 ? 'denied' : 'error', raw.blockedNavigations.length > 0 ? 'url:navigation-blocked' : 'error:navigation', message, { url: raw.url });
    }

    const page = await context.visibleText();
    const block = detectBlock({ status: page.status, url: requestedUrl, finalUrl: page.url, text: page.text, html: raw.html });
    if (block.blocked) {
      const host = hostOf(page.url) ?? hostOf(requestedUrl);
      if (host !== null) markBlocked(host, block.reason);
      return result(use, 'blocked', `block:${block.reason}`, [...notes, '이 사이트는 막혔습니다. 다시 시도하지 말고 다른 출처를 찾으세요.'].join('. '), {
        url: page.url,
      });
    }

    if (/^https?:/i.test(page.url)) {
      pages.set(page.url, { url: page.url, text: page.text, fetchedAt: kstIso(now()), sponsored: isSponsored(page.text) });
    }
    const status = page.status === null ? '' : ` (${page.status})`;
    return result(use, 'done', null, [...notes, `지금 페이지: ${page.url}${status}`].join('. '), { url: page.url });
  }

  async function resolveTarget(
    action: Extract<ParsedAction, { member: 'left_click' }>,
  ): Promise<{ ok: true; target: ElementInfo } | { ok: false; reason: 'click:no-target' | 'click:covered' }> {
    if (action.target.type === 'coordinate') {
      const el = await context.elementAt(action.target.x, action.target.y);
      return el ? { ok: true, target: el } : { ok: false, reason: 'click:no-target' };
    }
    const ref = action.target.ref;
    const el = (await context.elements()).find((e) => e.ref === ref) ?? null;
    if (!el) return { ok: false, reason: 'click:no-target' };
    // 가운데를 누르므로 그 자리에 실제로 있는 요소가 검사한 요소여야 한다(덮은 막을 누르지 않게)
    const atPoint = await context.elementAt(el.x, el.y);
    if (!atPoint || atPoint.ref === null || atPoint.ref !== el.ref) return { ok: false, reason: 'click:covered' };
    return { ok: true, target: el };
  }

  async function execute(use: BrowserToolUse): Promise<ExecResult> {
    // ① 꺼 둔 구성원, 모르는 구성원, 모르는 입력 모양
    const parsed = parseBrowserAction(use);
    if (!parsed.ok) return result(use, 'denied', `member:${parsed.reason}`, '이 동작은 쓸 수 없습니다.');
    const action = parsed.action;
    if (options.signal?.aborted) return result(use, 'error', 'error:cancelled', '멈췄습니다.');
    rateDenied = null;
    navigateSlotTaken = false;

    switch (action.member) {
      case 'navigate': {
        // ② 주소 검사, 막힌 사이트
        const check = guard(action.url);
        if (!check.ok) return result(use, 'denied', `url:${check.reason}`, `${BLOCKED_NAV_NOTE}. 이 주소는 열 수 없습니다.`);
        const host = hostOf(action.url) as string;
        if (blocked.has(host) || limiter.isBlocked(host)) {
          return result(use, 'denied', 'host:blocked', '이 사이트는 막혀 있어 열지 않습니다. 다른 출처를 찾으세요.');
        }
        // ③ 속도 제한
        const slot = await limiter.acquire(host, options.signal);
        if (!slot.ok) {
          const reason = `rate:${slot.reason}`;
          const message = slot.reason === 'daily-limit' ? '오늘 이 사이트에서 열 수 있는 페이지를 다 썼습니다. 다른 출처를 찾으세요.' : '이 사이트는 지금 열 수 없습니다.';
          return result(use, 'denied', reason, message);
        }
        // ⑥~⑧
        navigateSlotTaken = true;
        let raw: RawActionResult;
        try {
          raw = await context.perform({ kind: 'navigate', url: action.url });
        } finally {
          navigateSlotTaken = false;
        }
        return afterPage(use, raw, action.url);
      }

      case 'left_click': {
        // ④ 누르기 대상
        const found = await resolveTarget(action);
        if (!found.ok) {
          const message = found.reason === 'click:covered' ? '그 요소 위를 다른 것이 덮고 있어 누르지 않습니다.' : '그 자리에서 누를 대상을 찾지 못했습니다.';
          return result(use, 'denied', found.reason, message);
        }
        const target = found.target;
        const check = checkClickTarget(target);
        if (!check.ok) return result(use, 'denied', check.reason, '이 버튼은 누르지 않습니다(로그인·결제·예약 신청·가입 등).');
        const before = (await context.visibleText()).url;
        // 보내기 버튼은 checkClickTarget이 검색 폼일 때만 통과시켰다
        const raw = await context.perform({ kind: 'click', x: target.x, y: target.y, submitsForm: isSubmit(target) });
        // 링크면 그 주소를, 아니면 누르기 전 페이지를 연 주소로 본다
        return afterPage(use, raw, target.href ?? before);
      }

      case 'type': {
        // ⑤ 입력 칸
        const focused = await context.focusedElement();
        if (!focused || !isSearchInput(focused)) {
          return result(use, 'denied', 'input:not-search', '검색창에만 입력합니다. 이 칸에는 입력하지 않습니다.');
        }
        // 줄바꿈은 Enter라 폼을 보낸다. 검색 폼이 아니면 치지 않는다
        if (/[\r\n]/.test(action.text) && focused.form !== null && !isSearchForm(focused.form)) {
          return result(use, 'denied', 'input:form-not-search', '검색 폼에서만 보냅니다.');
        }
        const submitsForm = /[\r\n]/.test(action.text) && focused.form !== null && isSearchForm(focused.form);
        const raw = await context.perform({ kind: 'type', text: action.text, submitsForm });
        const after = await afterPage(use, raw, raw.url);
        return after.outcome === 'done' ? { ...after, typedQuery: action.text } : after;
      }

      case 'key': {
        // 검색창에서 Enter로 검색을 보내는 것만 한다
        const focused = await context.focusedElement();
        if (!focused || !isSearchInput(focused)) {
          return result(use, 'denied', 'input:not-search', '검색창에서만 키를 누릅니다.');
        }
        if (!/^(enter|return)$/i.test(action.text.trim())) {
          return result(use, 'denied', 'input:key-not-allowed', '검색창에서 Enter만 누릅니다.');
        }
        if (focused.form !== null && !isSearchForm(focused.form)) {
          return result(use, 'denied', 'input:form-not-search', '검색 폼에서만 보냅니다.');
        }
        const raw = await context.perform({ kind: 'key', key: 'Enter', submitsForm: focused.form !== null });
        return afterPage(use, raw, raw.url);
      }

      case 'get_page_text': {
        const raw = await context.perform({ kind: 'read' });
        const after = await afterPage(use, raw, raw.url);
        if (after.outcome !== 'done') return after;
        return { ...after, message: `${after.message}\n\n${(raw.text ?? '').slice(0, maxText)}` };
      }

      case 'read_page': {
        const raw = await context.perform({ kind: 'read' });
        const after = await afterPage(use, raw, raw.url);
        if (after.outcome !== 'done') return after;
        const text = (raw.text ?? '').slice(0, maxText);
        const list = (await context.elements()).map(describe).join('\n');
        return { ...after, message: `${after.message}\n\n${text}\n\n누를 수 있는 것:\n${list || '(없음)'}` };
      }

      case 'screenshot': {
        const raw = await context.perform({ kind: 'screenshot' } satisfies BrowserAction);
        if (raw.error !== null || !raw.image) return result(use, 'error', 'error:screenshot', '화면을 찍지 못했습니다.');
        return result(use, 'done', null, `지금 페이지: ${raw.url}`, { url: raw.url, image: raw.image });
      }
    }
  }

  return {
    async run(use) {
      let out: ExecResult;
      try {
        out = await execute(use);
      } catch (error) {
        const text = error instanceof Error ? error.message : String(error);
        out = result(use, 'error', 'error:exception', `동작을 실행하지 못했습니다: ${text}`);
      }
      options.onStep?.(use, out);
      return out;
    },

    blockedHosts() {
      return [...blocked].map(([host, reason]) => ({ host, reason }));
    },
  };
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** read_page 결과의 요소 한 줄. 예: [ref_3] 버튼 "예약하기" (512, 300) */
function describe(el: ElementInfo): string {
  const kind = el.role === 'searchbox' || el.type === 'search' ? '검색창' : (ROLE_NAMES[el.tag] ?? el.tag);
  const label = el.text || el.ariaLabel || el.value || el.placeholder || el.title || '';
  return `[${el.ref ?? '-'}] ${kind} "${label.slice(0, 80)}" (${el.x}, ${el.y})`;
}
