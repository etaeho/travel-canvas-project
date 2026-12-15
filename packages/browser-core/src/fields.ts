// 입력 칸 종류 판단(04의 5-2절). 종류만 알려 준다. 막을지는 앱마다 정한다.
// 웹 에이전트는 secret·email·tel·file을 막고, 웹 제어 MCP는 secret·file만 막는다(05의 7절 Y3).
import type { ElementInfo, FormInfo, InputInfo } from './elements';

export type FieldKind = 'secret' | 'email' | 'tel' | 'search' | 'file' | 'other';

/** 카드 칸 낱말. 카드 칸이 있는 폼의 보내기는 마지막 단계다(final-step.ts) */
const CARD_WORDS: readonly string[] = [
  'card', // 카드
  'cc', // 카드(cc-number 등). 짧아서 낱말이 같을 때만
  'cvc', // 카드 보안 번호
  'cvv',
  'cvn',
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
  '주민등록번호', // 주민등록번호는 남에게 줄 값이 아니다
  '주민번호',
  ...CARD_WORDS,
];

/**
 * 낱말 전체가 같을 때만 비밀 칸으로 보는 말. 앞에서 시작하는 것까지 찾으면
 * passenger, passport, pinterest 같은 보통 칸이 걸린다.
 */
const SECRET_EXACT_TOKENS: readonly string[] = [
  'pwd',
  'pass',
  'secret',
  'pin',
  'cvn', // 카드 보안 번호
  'expiry', // 카드 유효기간
  'authcode', // 인증 코드
  'smscode',
  'verifycode',
  'authno', // 인증번호
  'authnum',
];

/** 이 낱말과 번호·코드 낱말이 함께 있으면 인증 칸이다(auth_no, sms_number) */
const AUTH_TOKENS: readonly string[] = ['auth', 'sms', 'verify', 'verification', 'cert', '인증'];
const NUMBER_TOKENS: readonly string[] = ['no', 'num', 'number', 'code', '번호', '코드'];

/** 코드 칸이지만 비밀이 아닌 것. 이 낱말이 함께 있으면 코드 칸을 비밀로 보지 않는다 */
const PLAIN_CODE_TOKENS: readonly string[] = [
  'promo', 'zip', 'postal', 'post', 'coupon', 'discount', 'voucher', 'country', 'area', 'gift', 'referral', 'invite',
  'product', 'item', 'region', 'currency', 'lang', 'language', 'color', 'airport', 'iata', 'station',
  '할인', '쿠폰', '우편', '추천', '상품', '국가', '지역', '프로모션', '초대', '공항', '역',
];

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

/**
 * 비밀번호·인증 코드를 줄여 쓴 낱말이 있는가(pwd, pass, pin, userpw, loginPwd, authCode).
 * 코드 칸(code, 코드)은 쿠폰·우편·국가 코드가 아니면 인증 코드로 본다.
 */
function hasSecretToken(...values: (string | null)[]): boolean {
  const ts = tokens(...values);
  if (ts.some((t) => SECRET_EXACT_TOKENS.includes(t) || SECRET_SUFFIXES.some((s) => t.endsWith(s)))) return true;
  const has = (list: readonly string[]) => ts.some((t) => list.some((w) => t === w || (/[가-힣]/.test(w) && t.includes(w))));
  if (has(AUTH_TOKENS) && has(NUMBER_TOKENS)) return true;
  const code = ts.some((t) => t === 'code' || t.includes('코드'));
  return code && !has(PLAIN_CODE_TOKENS);
}

/** 칸 정보만 견준다. 같은 칸인지 볼 때 쓴다 */
function sameInput(a: InputInfo, b: InputInfo): boolean {
  const keys = ['tag', 'type', 'role', 'name', 'id', 'placeholder', 'autocomplete', 'ariaLabel'] as const;
  return keys.every((k) => (a[k] ?? null) === (b[k] ?? null)) && (a.label ?? null) === (b.label ?? null) && (a.maxLength ?? null) === (b.maxLength ?? null);
}

const SHORT_TEXT_TYPES = [null, 'text', 'tel', 'number', 'password'];

/**
 * 네 칸으로 나눈 카드 번호 칸들. 폼 안에서 잇달아 나오는
 * (1) maxlength=4인 글 칸 셋 이상, 또는 (2) 이름이 같은 앞말에 1·2·3·4가 붙은 칸 넷(num1~num4).
 * 전화번호를 셋으로 나눈 칸(3·4·4)은 걸리지 않는다.
 */
export function splitCardInputs(form: FormInfo | null): InputInfo[] {
  if (!form) return [];
  const inputs = form.inputs.filter((i) => i.tag === 'input' && SHORT_TEXT_TYPES.includes(i.type));
  const out: InputInfo[] = [];
  let run: InputInfo[] = [];
  const flush = () => {
    if (run.length >= 3) out.push(...run);
    run = [];
  };
  for (const input of form.inputs) {
    if (inputs.includes(input) && input.maxLength === 4) run.push(input);
    else flush();
  }
  flush();
  const numbered = inputs.map((i) => /^(.*?)[_-]?([1-4])$/.exec(i.name ?? ''));
  for (let i = 0; i + 3 < inputs.length; i++) {
    const four = numbered.slice(i, i + 4);
    if (four.every((m, k) => m !== null && m[1] === four[0]![1] && m[2] === String(k + 1))) out.push(...inputs.slice(i, i + 4));
  }
  return out;
}

/** 이 칸이 네 칸으로 나눈 카드 번호의 한 칸인가 */
function inSplitCard(el: InputInfo): boolean {
  const form = (el as Partial<ElementInfo>).form ?? null;
  return splitCardInputs(form).some((i) => sameInput(i, el));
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
  if (inSplitCard(el)) return 'secret';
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
  if (inSplitCard(el)) return true;
  return hasWord(CARD_WORDS, el.name, el.id, el.placeholder, el.ariaLabel, el.label ?? null);
}
