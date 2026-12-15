// 입력 칸 종류 판단(04의 5-2절). 종류만 알려 준다. 막을지는 앱마다 정한다.
// 웹 에이전트는 secret·email·tel·file을 막고, 웹 제어 MCP는 secret·file만 막는다(05의 7절 Y3).
import type { InputInfo } from './elements';

export type FieldKind = 'secret' | 'email' | 'tel' | 'search' | 'file' | 'other';

/** 카드 칸 낱말. 카드 칸이 있는 폼의 보내기는 마지막 단계다(final-step.ts) */
const CARD_WORDS: readonly string[] = [
  'card', // 카드
  'cc', // 카드(cc-number 등). 짧아서 낱말이 같을 때만
  'cvc', // 카드 보안 번호
  'cvv',
  '카드',
  '유효기간', // 카드 유효기간
];

/** 비밀 칸 낱말: 비밀번호, 인증번호, 그리고 카드 */
const SECRET_WORDS: readonly string[] = [
  'password', // 비밀번호
  'passwd',
  'pw', // 짧아서 낱말이 같을 때만
  'otp', // 일회용 인증번호
  '비밀번호',
  '인증번호',
  '보안코드',
  '암호', // 비밀번호의 다른 말
  '비번',
  '핀번호',
  ...CARD_WORDS,
];

/**
 * 낱말 전체가 같을 때만 비밀 칸으로 보는 말. 앞에서 시작하는 것까지 찾으면
 * passenger, passport, pinterest 같은 보통 칸이 걸린다.
 */
const SECRET_EXACT_TOKENS: readonly string[] = ['pwd', 'pass', 'secret', 'pin'];

/** 낱말이 이것으로 끝나면 비밀 칸으로 본다(userpw, loginpwd, newpassword) */
const SECRET_SUFFIXES: readonly string[] = ['pw', 'pwd', 'passwd', 'password'];

/** 이메일 칸 낱말 */
const EMAIL_WORDS: readonly string[] = ['email', 'mail', '이메일'];

/** 전화 칸 낱말 */
const TEL_WORDS: readonly string[] = ['phone', 'tel', 'mobile', '전화', '휴대폰'];

/** 검색 칸 낱말 */
const SEARCH_WORDS: readonly string[] = ['search', 'query', 'q', '검색'];

/** name·id·placeholder 등을 낱말로 나눈다. 'searchBox' → search, box */
function tokens(...values: (string | null)[]): string[] {
  return values
    .filter((v): v is string => typeof v === 'string')
    .flatMap((v) => v.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9가-힣]+/))
    .filter((t) => t !== '');
}

function hasWord(words: readonly string[], ...values: (string | null)[]): boolean {
  const ts = tokens(...values);
  // 한글 낱말은 붙여 쓴 꼴도 찾는다(예: '검색어', '비밀번호입력').
  // 세 글자 넘는 영문 낱말은 앞에서 시작하면 찾는다(예: 'passwordConfirm' 안의 password).
  return words.some((w) => ts.some((t) => t === w || (/[가-힣]/.test(w) && t.includes(w)) || (w.length > 2 && t.startsWith(w))));
}

/** 비밀번호를 줄여 쓴 낱말이 있는가(pwd, pass, pin, userpw, loginPwd) */
function hasSecretToken(...values: (string | null)[]): boolean {
  return tokens(...values).some((t) => SECRET_EXACT_TOKENS.includes(t) || SECRET_SUFFIXES.some((s) => t.endsWith(s)));
}

/** 검색이 아닌 종류. 정해지지 않으면 null */
function baseKind(el: InputInfo): Exclude<FieldKind, 'search' | 'other'> | null {
  const type = el.type;
  if (type === 'file') return 'file';
  if (type === 'password') return 'secret';
  if (type === 'hidden') return 'secret'; // 판단이 서지 않는 숨긴 칸은 비밀 칸으로 본다
  const autocomplete = (el.autocomplete ?? '').toLowerCase();
  if (/cc-|password|one-time-code/.test(autocomplete)) return 'secret';
  const sources = [el.name, el.id, el.placeholder, el.ariaLabel, el.autocomplete, el.label ?? null] as const;
  if (hasWord(SECRET_WORDS, ...sources) || hasSecretToken(...sources)) return 'secret';
  if (type === 'email' || autocomplete.includes('email') || hasWord(EMAIL_WORDS, ...sources)) return 'email';
  if (type === 'tel' || autocomplete.includes('tel') || hasWord(TEL_WORDS, ...sources)) return 'tel';
  return null;
}

/**
 * 검색창인가. input[type=search], role=searchbox, 또는
 * name·id·placeholder에 search·query·q·검색이 있는 input[type=text].
 * 비밀·이메일·전화·파일 칸은 늘 아니다.
 */
export function isSearchField(el: InputInfo): boolean {
  if (baseKind(el) !== null) return false;
  if (el.tag !== 'input') return el.role === 'searchbox' && el.tag !== 'textarea';
  const type = el.type ?? 'text';
  if (type === 'search') return true;
  if (el.role === 'searchbox') return true;
  if (type !== 'text') return false;
  return hasWord(SEARCH_WORDS, el.name, el.id, el.placeholder);
}

/**
 * 칸 종류. 판단 순서: 파일 → 비밀 → 이메일 → 전화 → 검색 → 그 밖.
 * 비밀 칸: type=password·hidden, autocomplete의 cc-*·password·one-time-code,
 * 이름·id·placeholder·aria-label·autocomplete·라벨에 비밀 낱말.
 */
export function classifyField(el: InputInfo): FieldKind {
  const base = baseKind(el);
  if (base !== null) return base;
  return isSearchField(el) ? 'search' : 'other';
}

/** 카드 칸인가: autocomplete가 cc-*이거나, 이름·id·placeholder·aria-label·라벨에 카드 낱말 */
export function isCardField(el: InputInfo): boolean {
  if ((el.autocomplete ?? '').toLowerCase().startsWith('cc-')) return true;
  return hasWord(CARD_WORDS, el.name, el.id, el.placeholder, el.ariaLabel, el.label ?? null);
}
