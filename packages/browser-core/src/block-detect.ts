// 차단 감지(웹 에이전트 04의 6-3절, 02의 W-F08. 웹 제어 MCP 04의 5-2절).
// 페이지를 연 결과로 사이트가 자동 접근을 막았는지 판단만 한다.
// 다시 시도하거나 피하는 일은 하지 않는다(D7).
import type { BlockReason } from './types';
import { checkUrl } from './url-guard';

export interface BlockInput {
  /** 마지막 응답 코드. 모르면 null */
  status: number | null;
  /** 열려고 한 주소 */
  url: string;
  /** 넘겨진 뒤의 주소 */
  finalUrl: string;
  /** 보이는 글 */
  text: string;
  html: string;
}

export type BlockResult = { blocked: false } | { blocked: true; reason: BlockReason };

/**
 * 보안 문자 화면의 글. 하나라도 보이면 막힌 것으로 본다.
 * 공백을 모두 지우고 소문자로 바꾼 글에서 찾는다.
 * 기사 내용으로 'captcha'가 나와도 막힘으로 본다. 놓치는 쪽보다 멈추는 쪽을 고른다.
 */
export const CAPTCHA_PHRASES: readonly string[] = [
  'captcha', // recaptcha, hcaptcha 포함
  '자동입력 방지',
  '보안문자',
  '로봇이 아닙니다',
  '비정상적인 접근',
  '접근이 제한',
  'not a robot',
  'unusual traffic',
];

/** 보안 문자 요소: class·id·name에 captcha가 있거나, captcha 주소를 여는 script·iframe */
const CAPTCHA_ELEMENT_PATTERNS: readonly RegExp[] = [
  /\b(?:class|id|name)\s*=\s*["'][^"']*captcha/i,
  /<(?:script|iframe)\b[^>]*\bsrc\s*=\s*["'][^"']*captcha/i,
];

/** 503일 때 이것이 보이면 차단 안내로 본다. 점검 안내와 가른다 */
export const BLOCK_NOTICE_PHRASES: readonly string[] = [
  '차단',
  '접근이 거부',
  '요청이 너무 많',
  'access denied',
  'blocked',
  'too many requests',
];

const BLOCKED: Record<BlockReason, BlockResult> = {
  'http-status': { blocked: true, reason: 'http-status' },
  captcha: { blocked: true, reason: 'captcha' },
  'login-wall': { blocked: true, reason: 'login-wall' },
  'rate-limit': { blocked: true, reason: 'rate-limit' },
};

export function detectBlock(input: BlockInput): BlockResult {
  const text = squash(input.text);

  // 보안 문자가 먼저다. 403과 함께 나와도 captcha로 적는다.
  if (detectCaptcha(input.text, input.html)) return BLOCKED.captcha;

  // 로그인 요구: 6-2의 로그인 호스트·경로로 넘겨졌거나, 401
  if (isLoginUrl(input.finalUrl) || input.status === 401) return BLOCKED['login-wall'];

  if (input.status === 429) return BLOCKED['rate-limit'];
  if (input.status === 403) return BLOCKED['http-status'];
  if (input.status === 503 && BLOCK_NOTICE_PHRASES.some((p) => text.includes(squash(p)))) {
    return BLOCKED['http-status'];
  }
  return { blocked: false };
}

/**
 * 보안 문자 화면인가. 보이는 글과 HTML을 본다.
 * 웹 제어 MCP는 로그인 판단(login-wall)과 따로 쓰려고 이것만 부른다.
 */
export function detectCaptcha(text: string, html: string): boolean {
  const squashed = squash(text);
  if (CAPTCHA_PHRASES.some((p) => squashed.includes(squash(p)))) return true;
  return CAPTCHA_ELEMENT_PATTERNS.some((re) => re.test(html));
}

function squash(s: string): string {
  return s.toLowerCase().replace(/\s+/g, '');
}

function isLoginUrl(url: string): boolean {
  const r = checkUrl(url);
  return !r.ok && (r.reason === 'blocked-host' || r.reason === 'blocked-path');
}
