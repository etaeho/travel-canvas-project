// 누르기 검사(05의 4-3절 4단계, C5). 막는 말 목록은 이 파일 한 곳에만 둔다.
import { checkUrl } from '../guard/url-guard';
import { isSearchInput } from './input-guard';
import type { ElementInfo, FormInfo } from './runner';

/** 누르지 않는 버튼의 말. 대상 글자·aria-label·value·title에서 찾는다 */
export const BLOCKED_CLICK_WORDS: readonly string[] = [
  '로그인',
  '결제',
  '예약하기',
  '예약 신청',
  '신청',
  '구매',
  '주문',
  '가입',
  '회원가입',
  '글쓰기',
  '등록',
  '제출',
  'Sign in',
  'Log in',
  'Pay',
  'Checkout',
  'Book now',
  'Reserve',
];

export type ClickCheck = { ok: true } | { ok: false; reason: string };

/** 한글은 띄어쓰기를 지우고 찾는다. 영문은 낱말 단위로 찾는다(Pay는 막고 Payment·display는 두지 않는다) */
function findBlockedWord(text: string): string | null {
  const squashed = text.replace(/\s+/g, '');
  const spaced = ` ${text.toLowerCase().replace(/[^a-z0-9가-힣]+/g, ' ')} `;
  for (const word of BLOCKED_CLICK_WORDS) {
    if (/[가-힣]/.test(word)) {
      if (squashed.includes(word.replace(/\s+/g, ''))) return word;
    } else if (spaced.includes(` ${word.toLowerCase()} `)) {
      return word;
    }
  }
  return null;
}

/** 폼을 보내는 버튼인가. 폼 밖의 버튼은 보내지 않는다 */
export function isSubmit(el: ElementInfo): boolean {
  if (el.form === null) return false;
  if (el.tag === 'button') return el.type === null || el.type === 'submit';
  return el.tag === 'input' && (el.type === 'submit' || el.type === 'image');
}

/** 검색 폼인가: role=search이거나 검색창이 있고, 비밀번호 칸이 없다 */
export function isSearchForm(form: FormInfo | null): boolean {
  if (!form) return false;
  if (form.inputs.some((i) => i.type === 'password')) return false;
  return form.role === 'search' || form.inputs.some(isSearchInput);
}

export function checkClickTarget(el: ElementInfo): ClickCheck {
  for (const value of [el.text, el.ariaLabel, el.value, el.title]) {
    if (!value) continue;
    const word = findBlockedWord(value);
    if (word) return { ok: false, reason: `click:blocked-word:${word}` };
  }
  if (el.href !== null && /^https?:/i.test(el.href)) {
    const check = checkUrl(el.href);
    if (!check.ok) return { ok: false, reason: `url:${check.reason}` };
  }
  if (isSubmit(el) && !isSearchForm(el.form)) return { ok: false, reason: 'click:submit-not-search' };
  return { ok: true };
}
