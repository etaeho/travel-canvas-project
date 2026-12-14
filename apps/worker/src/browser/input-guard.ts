// 입력 칸 검사(05의 4-3절 5단계). 검색창에만 입력한다.
import type { InputInfo } from './runner';

/** 늘 막는 칸: 비밀번호, 이메일, 전화, 카드 */
const SECRET_TYPES: readonly string[] = ['password', 'email', 'tel', 'number', 'file', 'hidden'];
const SECRET_WORDS: readonly string[] = ['password', 'passwd', 'pw', 'email', 'mail', 'phone', 'tel', 'mobile', 'card', 'cc', 'cvc', 'cvv', '비밀번호', '이메일', '전화', '휴대폰', '카드'];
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
  // 한글 낱말은 붙여 쓴 꼴도 찾는다(예: '검색어', '비밀번호입력')
  return words.some((w) => ts.some((t) => t === w || (/[가-힣]/.test(w) && t.includes(w)) || (w.length > 2 && t.startsWith(w))));
}

/** 비밀번호·이메일·전화·카드 칸인가 */
export function isSecretInput(el: InputInfo): boolean {
  if (el.type !== null && SECRET_TYPES.includes(el.type)) return true;
  if ((el.autocomplete ?? '').toLowerCase().match(/cc-|password|email|tel|one-time-code/)) return true;
  return hasWord(SECRET_WORDS, el.name, el.id, el.placeholder, el.ariaLabel, el.autocomplete);
}

/**
 * 검색창인가. input[type=search], role=searchbox, 또는
 * name·id·placeholder에 search·query·q·검색이 있는 input[type=text].
 * 비밀번호·이메일·전화·카드 칸은 늘 아니다.
 */
export function isSearchInput(el: InputInfo): boolean {
  if (el.tag !== 'input') return el.role === 'searchbox' && el.tag !== 'textarea' && !isSecretInput(el);
  if (isSecretInput(el)) return false;
  const type = el.type ?? 'text';
  if (type === 'search') return true;
  if (el.role === 'searchbox') return true;
  if (type !== 'text') return false;
  return hasWord(SEARCH_WORDS, el.name, el.id, el.placeholder);
}
