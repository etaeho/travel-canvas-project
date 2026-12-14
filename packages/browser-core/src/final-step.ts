// 마지막 단계 판단(02의 B-F13, 04의 5-2절, 05의 4-3절 2). 순수 함수다.
// 돌이킬 수 없는 버튼은 사람이 누른다. 목록은 이 파일 한 곳에만 둔다. 설정으로 바꿀 수 없다.
// 놓치는 쪽보다 멈추는 쪽을 고른다. 헷갈리는 말은 마지막 단계로 본다.
// 단, 보통의 "확인", "다음", "검색"은 넣지 않는다.
import type { ElementInfo } from './elements';
import { isCardField } from './fields';
import { classifyUrl, isFinalStepPath } from './url-guard';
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
];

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

function isFinalStepAction(action: string): boolean {
  if (isFinalStepPath(pathOf(action), { strict: false })) return true;
  const tokens = pathOf(action).toLowerCase().split(/[^a-z0-9]+/);
  if (tokens.some((t) => FORM_ACTION_TOKENS.includes(t))) return true;
  // 가입 폼 보내기와 로그아웃 폼도 마지막 단계다(04의 3-3절)
  const cls = /^https?:/i.test(action) ? classifyUrl(action) : 'ok';
  return cls === 'signup' || cls === 'logout';
}

/**
 * 이 요소를 누르면 마지막 단계인가.
 * 판단 순서: 말 → 폼 action(짧은 마디 포함) → 링크 주소(긴 경로만) → 카드 칸이 있는 폼의 보내기.
 * why: `word:<말>`, `form-action`, `link`, `card-form`.
 */
export function checkFinalStep(el: ElementInfo): FinalStepCheck {
  const labels = [el.text, el.ariaLabel, valueIsLabel(el) ? el.value : null, el.title];
  for (const label of labels) {
    if (!label) continue;
    const word = wordIn(label);
    if (word) return { final: true, why: `word:${word}` };
  }

  const submits = submitsForm(el);
  if (submits && el.form?.action && isFinalStepAction(el.form.action)) return { final: true, why: 'form-action' };

  if (el.href !== null && /^https?:/i.test(el.href) && isFinalStepPath(pathOf(el.href), { strict: true })) {
    return { final: true, why: 'link' };
  }

  if (submits && el.form?.inputs.some(isCardField)) return { final: true, why: 'card-form' };
  return NOT_FINAL;
}
