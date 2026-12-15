// 동작 넷(navigate, click, type, press_key)이 함께 쓰는 것(05의 4-1절).
// 요소 번호 맞추기, AI 동작 표시와 가라앉기, 차단·로그인 판단, 결과 만들기.
import type { Locator } from 'playwright';
import {
  VISIBLE_TEXT_JS,
  classifyUrl,
  detectBlock,
  detectCaptcha,
  maskSecretText,
  type ElementInfo,
  type RateLimiter,
} from '@needed/browser-core';
import type { Space } from '../browser/space';
import { fingerprintOf, openPage } from '../page/read';
import { elementPaths, inspectList, settled, type InspectedElement } from '../page/scripts';
import { ToolError, type ReasonCode, type ToolOutcome, type ToolStatus } from '../types';

/** 사용자에게 전할 문장(03의 6절) */
export const SAY = {
  login: (space: Space) => `'${space.name}' 창에서 로그인해 주세요. 마치면 알려 주세요.`,
  finalStep: (space: Space, button: string) => `'${space.name}' 창에서 내용을 보시고 [${button}]을 직접 눌러 주세요.`,
  finalStepPage: (space: Space) => `'${space.name}' 창에서 내용을 보시고 마지막 단계는 직접 진행해 주세요.`,
  logout: (space: Space) => `'${space.name}' 창에서 로그아웃은 직접 해 주세요.`,
  secret: (field: string) => `${field} 칸은 사용자가 직접 채웁니다.`,
  blocked: (until: string) => `이 사이트가 자동 접근을 막았습니다. ${until}까지 쓰지 않습니다.`,
  resting: (until: string) => `이 사이트는 자동 접근이 막혀 쉬는 중입니다. ${until}까지 쓰지 않습니다.`,
  dailyLimit: () => '오늘 이 사이트에서 열 수 있는 페이지를 다 썼습니다.',
  privateAddress: () => '내부망 주소라 열 수 없습니다.',
  scheme: () => 'http, https 주소만 열 수 있습니다.',
  download: () => '내려받기는 하지 않습니다.',
  crossSiteUrl: (space: Space) =>
    `'${space.name}' 창에서 읽은 값이 다른 사이트로 가는 주소에 들어 있습니다. 보내도 되는 값이면 그 주소를 직접 열어 주세요.`,
  crossSiteText: (space: Space) => `'${space.name}' 창에서 읽은 값을 다른 사이트의 칸에 쓰려 했습니다. 보내도 되는 값이면 직접 입력해 주세요.`,
  windowClosed: (space: Space) => `'${space.name}' 창이 닫혔습니다. 계속하려면 새 공간을 여세요.`,
} as const;

/** 결과를 만든다. 공간, 주소, 제목을 붙인다 */
export async function outcome(
  space: Space,
  status: ToolStatus,
  reason?: ReasonCode,
  extra: { say?: string; data?: Record<string, unknown> } = {},
): Promise<ToolOutcome> {
  const out: ToolOutcome = { status, space: { id: space.id, name: space.name } };
  if (reason) out.reason = reason;
  if (space.state === 'open' && !space.page.isClosed()) {
    out.url = maskSecretText(space.currentUrl());
    const title = await settled(space.page, () => space.title()).catch(() => null);
    if (title !== null) out.title = maskSecretText(title);
  }
  if (extra.say) out.say = extra.say;
  if (extra.data) out.data = extra.data;
  return out;
}

/**
 * 오류를 결과로. ToolError가 아니면 internal(시간 초과는 timeout).
 * hideMessage면 오류 글을 넣지 않는다(type: 쓰려던 글이 오류 글에 섞일 수 있다).
 */
export async function errorOutcome(space: Space, error: unknown, options: { hideMessage?: boolean } = {}): Promise<ToolOutcome> {
  if (error instanceof ToolError) {
    const say = error.reason === 'window-closed' ? SAY.windowClosed(space) : undefined;
    return outcome(space, 'error', error.reason, say ? { say } : {});
  }
  if (space.state !== 'open' || space.page.isClosed()) return outcome(space, 'error', 'window-closed', { say: SAY.windowClosed(space) });
  const message = error instanceof Error ? error.message : String(error);
  if (/timeout/i.test(message)) return outcome(space, 'error', 'timeout');
  if (options.hideMessage) return outcome(space, 'error', 'internal');
  return outcome(space, 'error', 'internal', { data: { message: maskSecretText(message.split('\n')[0] ?? '') } });
}

/** 시각을 사람이 읽는 꼴로(사용자 컴퓨터 시간대) */
function timeText(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 쉬는 사이트가 풀리는 시각 */
export function restingUntil(limiter: RateLimiter, host: string): string {
  for (const [site, count] of Object.entries(limiter.counts())) {
    if ((host === site || host.endsWith(`.${site}`)) && count.blocked) return timeText(count.blocked.until);
  }
  return '1시간 뒤';
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * 요소 번호를 맞춘다(04의 4-3절). 목록을 다시 만들고, 같은 번호의 지문이 같을 때만 그 요소를 준다.
 * 번호 모양이 틀리거나 기억에 없으면 unknown-ref, 다르면 stale-ref.
 */
export async function matchRef(space: Space, ref: string): Promise<InspectedElement> {
  const page = openPage(space);
  const m = /^e([1-9]\d*)$/.exec(ref);
  const remembered = space.refs?.items.get(ref);
  if (!m || !space.refs || !remembered) {
    throw new ToolError('unknown-ref', `요소 번호 ${ref}를 모릅니다. read_page로 먼저 읽으세요.`);
  }
  if (space.currentUrl() !== space.refs.url) {
    throw new ToolError('stale-ref', '페이지가 바뀌었습니다. 페이지를 다시 읽으세요.');
  }
  const list = await settled(page, () => inspectList(page));
  const el = list[Number(m[1]) - 1];
  if (!el || JSON.stringify(fingerprintOf(el)) !== JSON.stringify(remembered)) {
    throw new ToolError('stale-ref', '페이지가 바뀌었습니다. 페이지를 다시 읽으세요.');
  }
  return el;
}

/** 요소의 locator. 같은 요소를 못 찾으면 stale-ref */
export async function locatorOf(space: Space, el: InspectedElement): Promise<Locator> {
  const paths = await elementPaths(space.page, [el]);
  const path = paths?.[0];
  if (!path) throw new ToolError('stale-ref', '페이지가 바뀌었습니다. 페이지를 다시 읽으세요.');
  return space.page.locator(`xpath=${path}`);
}

/** 두 요소가 같은가(지문으로) */
export function sameElement(a: ElementInfo, b: ElementInfo): boolean {
  const fp = (e: ElementInfo) => JSON.stringify(fingerprintOf({ ...e, index: 0 }));
  return fp(a) === fp(b);
}

/** 폼을 보내는 버튼인가 */
export function submitsForm(el: ElementInfo): boolean {
  if (el.form === null) return false;
  if (el.tag === 'button') return el.type === null || el.type === 'submit';
  return el.tag === 'input' && (el.type === 'submit' || el.type === 'image');
}

/** 비밀번호 칸이 있는 폼인가 */
export function isLoginForm(el: ElementInfo): boolean {
  return el.form?.inputs.some((i) => i.type === 'password') ?? false;
}

/** 칸 이름. 사용자에게 보일 문장에 쓴다. 값은 넣지 않는다 */
export function fieldName(el: ElementInfo): string {
  const name = el.label || el.ariaLabel || el.placeholder || el.name || '이';
  return maskSecretText(name).slice(0, 40);
}

/**
 * AI 동작 하나를 돌린다(05의 4-1절 3~5).
 * 표시를 올리고 → fn → 가라앉기 → 표시를 내린다. 그동안 요청 검사가 끊은 것을 결과로 바꾼다.
 * 끊은 것이 없으면 null.
 */
export async function runAiAction(
  space: Space,
  limiter: RateLimiter,
  fn: () => Promise<void>,
  options: { hideMessage?: boolean; strictNonGet?: boolean } = {},
): Promise<ToolOutcome | null> {
  space.beginAiAction({ strictNonGet: options.strictNonGet ?? false });
  let failure: unknown = null;
  try {
    await fn();
  } catch (error) {
    failure = error;
  } finally {
    await space.endAiAction();
  }
  const hits = space.finalStepHits.splice(0);
  if (hits.length > 0) {
    return outcome(space, 'needs_user', 'final-step', { say: SAY.finalStepPage(space), data: { stoppedAt: hits.map(maskSecretText) } });
  }
  const limit = space.limitHits.splice(0)[0];
  if (limit) {
    const host = hostOf(limit.url) ?? '';
    if (limit.reason === 'daily-limit') return outcome(space, 'refused', 'daily-limit', { say: SAY.dailyLimit() });
    return outcome(space, 'blocked', 'site-resting', { say: SAY.resting(restingUntil(limiter, host)) });
  }
  if (space.downloadHits.splice(0).length > 0) return outcome(space, 'refused', 'download', { say: SAY.download() });
  const blocked = space.navBlocks.splice(0)[0];
  if (blocked && blocked.why !== 'missing' && blocked.why !== 'failed') {
    return outcome(space, 'refused', 'private-address', { say: SAY.privateAddress() });
  }
  if (failure !== null) {
    // 끊긴 이동(대응표 없음 등)은 오류 화면으로 바뀐다. 동작 자체는 했다
    const message = failure instanceof Error ? failure.message : String(failure);
    if (/net::ERR_|interrupted by another navigation/i.test(message)) return null;
    return errorOutcome(space, failure, options);
  }
  return null;
}

/**
 * 끝난 페이지를 판단한다(05의 4-1절 6, 04의 5-2절).
 * 보안 문자·차단이면 사이트를 쉬게 하고 blocked. 로그인 화면이면 needs_user. 아니면 null.
 */
export async function judgePage(space: Space, limiter: RateLimiter): Promise<ToolOutcome | null> {
  if (space.state !== 'open' || space.page.isClosed()) return outcome(space, 'error', 'window-closed', { say: SAY.windowClosed(space) });
  const page = space.page;
  const url = space.currentUrl();
  const host = hostOf(url);
  if (!host || !/^https?:/.test(url)) return null;
  const { text, html, list } = await settled(page, async () => ({
    text: await page.evaluate<string>(VISIBLE_TEXT_JS),
    html: await page.content(),
    list: await inspectList(page),
  }));
  // 보안 문자가 먼저다
  if (detectCaptcha(text, html)) {
    limiter.markBlocked(host, 'captcha');
    return outcome(space, 'blocked', 'captcha', { say: SAY.blocked(restingUntil(limiter, host)) });
  }
  // 응답 코드로 막힘(429, 403, 503+안내). 로그인 판단은 아래에서 따로 한다.
  // detectBlock의 로그인 판단(login-wall)을 쓰지 않으려고 401을 빼고 주소 칸을 비워 넘긴다.
  const status = space.lastStatus === 401 ? null : space.lastStatus;
  const block = detectBlock({ status, url: 'about:blank', finalUrl: 'about:blank', text, html });
  if (block.blocked && block.reason !== 'login-wall') {
    limiter.markBlocked(host, block.reason);
    return outcome(space, 'blocked', block.reason === 'rate-limit' ? 'rate-limit' : 'http-status', {
      say: SAY.blocked(restingUntil(limiter, host)),
    });
  }
  const loginScreen =
    list.some((el) => el.tag === 'input' && el.type === 'password') || classifyUrl(url) === 'login' || space.lastStatus === 401;
  if (loginScreen) return outcome(space, 'needs_user', 'login-needed', { say: SAY.login(space) });
  return null;
}
