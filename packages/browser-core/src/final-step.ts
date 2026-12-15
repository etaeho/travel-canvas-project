// 마지막 단계 판단(02의 B-F13, 04의 5-2절, 05의 4-3절 2). 순수 함수다.
// 돌이킬 수 없는 버튼은 사람이 누른다. 목록은 이 파일 한 곳에만 둔다. 설정으로 바꿀 수 없다.
// 놓치는 쪽보다 멈추는 쪽을 고른다. 헷갈리는 말은 마지막 단계로 본다.
// 단, 보통의 "확인", "다음", "검색"은 넣지 않는다.
import type { ElementInfo } from './elements';
import { isCardField, splitCardInputs } from './fields';
import { classifyUrl, isFinalStepPath, isFinalStepPostPath } from './url-guard';
import { findWord } from './words';

/**
 * 마지막 단계 말. 버튼 글자, aria-label, value, title에서 찾는다.
 * 한글은 띄어쓰기를 지우고 찾고, 영문은 낱말 단위로 찾는다(findWord).
 */
export const FINAL_STEP_WORDS: readonly string[] = [
  // ── 한국어(05의 8절) ──
  '예약 확정', // 예약을 끝낸다
  '예약 완료',
  '결제', // 결제하기, 결제 진행
  '구매', // 구매하기
  '주문', // 주문하기
  '게시', // 글 올리기
  '등록', // 후기·글 등록
  '보내기', // 메시지·글 보내기
  '전송',
  '신청 완료',
  '제출',
  '송금', // 돈 보내기
  '이체',
  '탈퇴', // 회원 탈퇴
  '삭제',
  '해지', // 계약·구독 해지
  '예약 취소',
  '로그아웃', // 사용자 상태를 바꾼다
  '가입하기', // 가입 폼 보내기
  '예약하기',
  '예약 신청',
  '예약 요청',
  '신청하기',
  '작성하기', // 글 쓰기 폼 보내기
  '작성 완료',
  '올리기', // 글·사진 올리기
  '댓글 달기',
  '답글 달기',
  '공유하기',
  // ── 같은 뜻의 영어 ──
  'Pay', // Pay, Pay now
  'Place order',
  'Order now',
  'Buy', // Buy, Buy now
  'Buy now',
  'Purchase',
  'Checkout',
  'Submit',
  'Post', // 글 올리기
  'Publish',
  'Send',
  'Transfer', // 송금
  'Register', // 등록
  'Book now',
  'Confirm booking',
  'Confirm reservation',
  'Confirm order',
  'Confirm payment',
  'Complete booking',
  'Complete purchase',
  'Delete',
  'Withdraw', // 탈퇴·출금
  'Unsubscribe',
  'Cancel booking',
  'Cancel reservation',
  'Cancel subscription',
  'Close account',
  'Log out',
  'Sign out',
  'Reserve',
  'Book', // Book, Book a table
  'Reply',
  'Post comment',
  'Add comment',
  'Submit order',
  'Sign up',
  'Create account',
  'Subscribe',
  'Donate',
];

/**
 * 글 전체가 이 말일 때만 마지막 단계다. 앞뒤에 다른 말이 붙으면 보는 말일 때가 많다
 * ('예약 안내', '신청 방법', '작성자').
 */
const FINAL_STEP_EXACT_WORDS: readonly string[] = ['예약', '신청', '작성'];

/**
 * GET 폼(검색, 거르기)을 보내는 버튼이면 보지 않는 말. 그 밖에는 마지막 단계다.
 * 'Apply filters', 'Confirm' 같은 거르기 버튼을 막지 않으려고 나눴다.
 */
const NOT_ON_GET_FORM_WORDS: readonly string[] = ['Confirm', 'Apply', 'Share'];

/**
 * GET이 아닌 폼을 보낼 때만 마지막 단계인 말. 글 안 어디에 있어도 찾는다('편집 완료').
 * 화면만 닫는 [완료] 버튼이 많아 폼 밖에서는 보지 않는다.
 */
const NON_GET_FORM_WORDS: readonly string[] = ['완료'];

/**
 * 마지막 단계 말을 품었지만 보기만 하는 말. 말을 찾기 전에 글에서 지운다.
 * 지우고도 마지막 단계 말이 남으면 그대로 마지막 단계다('결제 내역 삭제' → 삭제).
 */
const VIEW_ONLY_PHRASES: readonly string[] = [
  '게시판', // 글 목록
  '게시글',
  '게시물',
  '등록일', // 정렬, 날짜 표시
  '주문내역', // 지난 기록 보기
  '결제내역',
  '구매내역',
  '송금내역',
  '이체내역',
];

/**
 * 폼 보내는 주소에서만 더 보는 마디. 글 올리기·보내기·지우기 폼이다.
 * 마디(영문·숫자 덩어리)가 이것과 같을 때만 찾는다.
 */
const FORM_ACTION_TOKENS: readonly string[] = [
  'submit', // /post/submit
  'publish',
  'send',
  'delete',
  'withdraw',
  'unsubscribe',
  'transfer',
  'purchase',
  'buy',
];

export type FinalStepCheck = { final: false } | { final: true; why: string };

const NOT_FINAL: FinalStepCheck = { final: false };

/** 폼을 보내는 버튼인가. 폼 밖의 버튼은 보내지 않는다 */
function submitsForm(el: ElementInfo): boolean {
  if (el.form === null) return false;
  if (el.tag === 'button') return el.type === null || el.type === 'submit';
  return el.tag === 'input' && (el.type === 'submit' || el.type === 'image');
}

/** 누르는 버튼 모양의 input인가. 이때만 value를 버튼 글자로 본다(입력 칸의 값은 보지 않는다) */
function valueIsLabel(el: ElementInfo): boolean {
  if (el.tag === 'button') return true;
  return el.tag === 'input' && ['submit', 'button', 'image', 'reset'].includes(el.type ?? '');
}

/** 보는 말을 띄어 쓴 꼴까지 찾는 식('주문 내역'도 찾는다) */
const VIEW_ONLY_PATTERNS: readonly RegExp[] = VIEW_ONLY_PHRASES.map((p) => new RegExp([...p].join('\\s*'), 'g'));

function wordIn(text: string): string | null {
  let rest = text;
  for (const re of VIEW_ONLY_PATTERNS) rest = rest.replace(re, ' ');
  return findWord(rest, FINAL_STEP_WORDS);
}

/** 주소의 경로. 주소가 아니면 글 그대로 */
function pathOf(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
}

function isFinalStepAction(action: string, nonGet: boolean): boolean {
  if (isFinalStepPath(pathOf(action), { strict: false })) return true;
  if (nonGet && isFinalStepPostPath(pathOf(action))) return true;
  const tokens = pathOf(action).toLowerCase().split(/[^a-z0-9]+/);
  if (tokens.some((t) => FORM_ACTION_TOKENS.includes(t))) return true;
  // 가입 폼 보내기와 로그아웃 폼도 마지막 단계다(04의 3-3절)
  const cls = /^https?:/i.test(action) ? classifyUrl(action) : 'ok';
  return cls === 'signup' || cls === 'logout';
}

/**
 * GET이 아닌 요청(폼 보내기, fetch)의 주소가 마지막 단계인가. 요청 검사가 쓴다.
 * 폼 action과 같은 기준에 예약·후기·댓글·승인·graphql 마디를 더 본다.
 */
export function isFinalStepRequest(url: string): boolean {
  return isFinalStepAction(url, true);
}

/** 글자를 모두 지운 꼴. 문장 부호와 기호도 지운다 */
function squash(text: string): string {
  return text.replace(/[\s\p{P}\p{S}]+/gu, '');
}

/** 버튼에 사람이 읽을 이름이 없는가(아이콘만 있는 버튼) */
function hasNoLabel(el: ElementInfo): boolean {
  const labels = [el.text, el.ariaLabel, valueIsLabel(el) ? el.value : null, el.title];
  return labels.every((label) => !label || squash(label) === '');
}

/** 글자도 aria-label도 없는 아이콘 버튼인가. 누른 뒤 GET이 아닌 요청이 나가면 마지막 단계로 본다 */
export function isIconOnly(el: ElementInfo): boolean {
  if (el.href !== null) return false;
  return hasNoLabel(el);
}

/**
 * 이 요소를 누르면 마지막 단계인가.
 * 판단 순서: 말 → 폼 action(짧은 마디 포함) → 아이콘 버튼 → 링크 주소(긴 경로만) → 카드 칸이 있는 폼의 보내기.
 * why: `word:<말>`, `form-action`, `icon-only`, `link`, `card-form`.
 */
export function checkFinalStep(el: ElementInfo): FinalStepCheck {
  const submits = submitsForm(el);
  const method = (el.form?.method ?? '').toLowerCase();
  const getSubmit = submits && method === 'get';
  const nonGetSubmit = submits && method !== 'get';

  const labels = [el.text, el.ariaLabel, valueIsLabel(el) ? el.value : null, el.title];
  for (const label of labels) {
    if (!label) continue;
    const word = wordIn(label);
    if (word) return { final: true, why: `word:${word}` };
    const whole = squash(label);
    const exact = FINAL_STEP_EXACT_WORDS.find((w) => whole === w);
    if (exact) return { final: true, why: `word:${exact}` };
    if (!getSubmit) {
      const notOnGet = findWord(label, NOT_ON_GET_FORM_WORDS);
      if (notOnGet) return { final: true, why: `word:${notOnGet}` };
    }
    if (nonGetSubmit) {
      const formWord = findWord(label, NON_GET_FORM_WORDS);
      if (formWord) return { final: true, why: `word:${formWord}` };
    }
  }

  if (submits && el.form?.action && isFinalStepAction(el.form.action, nonGetSubmit)) return { final: true, why: 'form-action' };

  if (nonGetSubmit && hasNoLabel(el)) return { final: true, why: 'icon-only' };

  if (el.href !== null && /^https?:/i.test(el.href) && isFinalStepPath(pathOf(el.href), { strict: true })) {
    return { final: true, why: 'link' };
  }

  if (submits && (el.form?.inputs.some(isCardField) || splitCardInputs(el.form).length > 0)) return { final: true, why: 'card-form' };
  return NOT_FINAL;
}
