// 도구 결과의 모양(04의 4-1절, 4-2절). 모든 도구가 이 모양으로 답한다.

export type ToolStatus = 'ok' | 'needs_user' | 'refused' | 'blocked' | 'error';

/** 이유 코드(04의 4-1절 표) */
export type ReasonCode =
  // needs_user
  | 'login-needed'
  | 'final-step'
  | 'logout'
  | 'waiting-for-user'
  | 'cross-site-data'
  // refused
  | 'secret-field'
  | 'card-number-text'
  | 'file-input'
  | 'download'
  | 'scheme'
  | 'private-address'
  | 'bad-url'
  | 'daily-limit'
  | 'space-limit'
  | 'key-not-allowed'
  | 'newline-in-text'
  | 'text-too-long'
  // blocked
  | 'captcha'
  | 'http-status'
  | 'rate-limit'
  | 'site-resting'
  // error
  | 'unknown-space'
  | 'unknown-ref'
  | 'stale-ref'
  | 'window-closed'
  | 'timeout'
  | 'profile-in-use'
  | 'no-display'
  | 'browser-not-installed'
  | 'screenshot-mask-failed'
  | 'internal';

export interface ToolOutcome {
  status: ToolStatus;
  /** 이유 코드. ok면 없다 */
  reason?: ReasonCode;
  space?: { id: string; name: string };
  url?: string;
  title?: string;
  /** AI가 사용자에게 그대로 전할 문장. needs_user·blocked·refused일 때 */
  say?: string;
  /** AI에게 주는 덧붙임 안내. 같은 거부를 되풀이할 때(03의 5절) */
  hint?: string;
  /** 도구별 칸 */
  data?: Record<string, unknown>;
}

export type FieldType =
  | 'text'
  | 'email'
  | 'tel'
  | 'date'
  | 'number'
  | 'search'
  | 'checkbox'
  | 'radio'
  | 'secret'
  | 'file'
  | 'other';

export type ElementFlag = 'final-step' | 'secret' | 'login-form' | 'disabled';

export interface PageElement {
  /** 'e3' */
  ref: string;
  kind: 'link' | 'button' | 'input' | 'select' | 'textarea' | 'other';
  /** 보이는 글자, 200자까지 */
  text: string;
  field?: FieldType;
  /** 비밀 칸이면 '가림'. 그 밖은 지금 값 200자까지 */
  value?: string;
  /** 링크. 질의는 그대로 둔다 */
  href?: string;
  flags: ElementFlag[];
}

/** 이유 코드가 붙은 오류. 도구 처리에서 ToolOutcome으로 바꾼다 */
export class ToolError extends Error {
  override name = 'ToolError';
  constructor(
    readonly reason: ReasonCode,
    message: string = reason,
  ) {
    super(message);
  }
}
