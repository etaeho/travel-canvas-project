import { describe, expect, it } from 'vitest';
import type { ElementInfo, FormInfo, InputInfo } from '../src/elements';
import { FINAL_STEP_WORDS, checkFinalStep, isFinalStepRequest } from '../src/final-step';

function field(over: Partial<InputInfo> = {}): InputInfo {
  return { tag: 'input', type: 'text', role: null, name: null, id: null, placeholder: null, autocomplete: null, ariaLabel: null, ...over };
}

function form(over: Partial<FormInfo> = {}): FormInfo {
  return { role: null, action: 'https://shop.example.test/reserve/step2', method: 'post', inputs: [field({ name: 'guest_name' })], ...over };
}

function el(over: Partial<ElementInfo> = {}): ElementInfo {
  return {
    tag: 'button',
    type: null,
    role: null,
    name: null,
    id: null,
    placeholder: null,
    autocomplete: null,
    ariaLabel: null,
    ref: 'ref_1',
    text: '',
    value: null,
    title: null,
    href: null,
    x: 10,
    y: 10,
    form: null,
    ...over,
  };
}

const button = (text: string, over: Partial<ElementInfo> = {}) => el({ text, ...over });
const link = (text: string, href: string) => el({ tag: 'a', text, href });

describe('checkFinalStep: 06의 BT04 완료 확인 ③', () => {
  it.each(['예약 확정', '결제하기', '게시', '보내기', 'Place order'])('[%s] → 참', (text) => {
    const out = checkFinalStep(button(text));
    expect(out.final).toBe(true);
  });

  it('value="구매" → 참', () => {
    expect(checkFinalStep(el({ tag: 'input', type: 'submit', value: '구매' }))).toEqual({ final: true, why: 'word:구매' });
  });

  it('[예약 안내] 링크, 보통 폼의 [다음], 검색 폼의 [검색] → 거짓', () => {
    expect(checkFinalStep(link('예약 안내', 'https://shop.example.test/reserve-guide'))).toEqual({ final: false });
    expect(checkFinalStep(button('다음', { type: 'submit', form: form() }))).toEqual({ final: false });
    const search = form({ role: 'search', action: 'https://shop.example.test/search', method: 'get', inputs: [field({ name: 'q' })] });
    expect(checkFinalStep(button('검색', { type: 'submit', form: search }))).toEqual({ final: false });
  });

  it('폼 action /post/submit, /payment → 참', () => {
    expect(checkFinalStep(button('저장', { form: form({ action: 'https://board.example.test/post/submit' }) }))).toEqual({
      final: true,
      why: 'form-action',
    });
    expect(checkFinalStep(button('다음', { form: form({ action: 'https://shop.example.test/payment' }) }))).toEqual({
      final: true,
      why: 'form-action',
    });
  });

  it('카드 칸이 있는 폼의 [다음] → 참', () => {
    const cardForm = form({
      action: 'https://pay.example.test/step',
      inputs: [field({ name: 'card_no', autocomplete: 'cc-number' }), field({ name: 'exp', placeholder: '유효기간' })],
    });
    expect(checkFinalStep(button('다음', { form: cardForm }))).toEqual({ final: true, why: 'card-form' });
  });
});

describe('checkFinalStep: 06의 BT04 완료 확인 ④ 말 찾기', () => {
  it('한글은 띄어쓰기를 지우고 찾는다', () => {
    expect(checkFinalStep(button('예약 확 정'))).toEqual({ final: true, why: 'word:예약 확정' });
  });

  it('영문은 낱말 단위: Payment history 링크 글은 거짓', () => {
    expect(checkFinalStep(link('Payment history', 'https://shop.example.test/my/history'))).toEqual({ final: false });
    expect(checkFinalStep(button('Pay'))).toEqual({ final: true, why: 'word:Pay' });
  });

  it('aria-label, title에서도 찾는다', () => {
    expect(checkFinalStep(el({ tag: 'button', ariaLabel: '주문하기' })).final).toBe(true);
    expect(checkFinalStep(el({ tag: 'button', title: 'Delete' })).final).toBe(true);
  });
});

describe('checkFinalStep: 판단 순서와 이유', () => {
  it('말이 폼 action보다 먼저다', () => {
    expect(checkFinalStep(button('결제', { form: form({ action: 'https://shop.example.test/payment' }) }))).toEqual({
      final: true,
      why: 'word:결제',
    });
  });

  it('폼 action은 짧은 마디(pay, order)도 본다', () => {
    expect(checkFinalStep(button('다음', { form: form({ action: 'https://shop.example.test/orders/new' }) }))).toEqual({
      final: true,
      why: 'form-action',
    });
  });

  it('폼 action이 가입·로그아웃 주소면 참', () => {
    expect(checkFinalStep(button('다음', { form: form({ action: 'https://shop.example.test/member/signup' }) }))).toEqual({
      final: true,
      why: 'form-action',
    });
  });

  it('폼을 보내지 않는 버튼(type=button)은 폼 action을 보지 않는다', () => {
    expect(checkFinalStep(button('더 보기', { type: 'button', form: form({ action: 'https://shop.example.test/payment' }) }))).toEqual({
      final: false,
    });
  });

  it('링크 주소는 긴 경로만 본다(strict)', () => {
    expect(checkFinalStep(link('다음 단계', 'https://shop.example.test/checkout'))).toEqual({ final: true, why: 'link' });
    expect(checkFinalStep(link('My orders', 'https://shop.example.test/orders'))).toEqual({ final: false });
  });

  it('보통 말(확인, 다음, 검색)은 마지막 단계가 아니다', () => {
    for (const text of ['확인', '다음', '검색', '예약 안내', '더 보기', 'Next', 'Search', 'OK']) {
      expect(checkFinalStep(button(text)), text).toEqual({ final: false });
    }
  });

  it('게시판·내역 같은 보는 말은 마지막 단계가 아니다', () => {
    for (const text of ['게시판', '주문 내역', '결제내역 보기', '등록일순']) {
      expect(checkFinalStep(link(text, 'https://board.example.test/list')), text).toEqual({ final: false });
    }
  });

  it('보는 말을 빼고도 마지막 단계 말이 남으면 참', () => {
    expect(checkFinalStep(button('결제 내역 삭제'))).toEqual({ final: true, why: 'word:삭제' });
  });

  it('비밀번호 칸만 있는 폼(로그인)은 카드 폼이 아니다', () => {
    const login = form({ action: 'https://shop.example.test/session', inputs: [field({ name: 'id' }), field({ type: 'password' })] });
    expect(checkFinalStep(button('다음', { form: login }))).toEqual({ final: false });
  });
});

describe('FINAL_STEP_WORDS', () => {
  it('05의 8절 말이 모두 있다', () => {
    for (const w of ['예약 확정', '결제', '구매', '주문', '게시', '등록', '보내기', '전송', '신청 완료', '제출', '송금', '이체', '탈퇴', '삭제', '해지', '예약 취소', '로그아웃']) {
      expect(FINAL_STEP_WORDS, w).toContain(w);
    }
  });

  it('같은 뜻의 영어가 있다', () => {
    for (const w of ['Pay', 'Place order', 'Buy now', 'Purchase', 'Checkout', 'Submit', 'Post', 'Publish', 'Send', 'Book now', 'Confirm booking', 'Delete', 'Unsubscribe']) {
      expect(FINAL_STEP_WORDS, w).toContain(w);
    }
  });

  it('보통의 확인, 다음, 검색은 없다', () => {
    for (const w of ['확인', '다음', '검색']) expect(FINAL_STEP_WORDS).not.toContain(w);
  });
});

describe('checkFinalStep: 자주 쓰는 말과 주소를 더 본다(검수 지적 2)', () => {
  it.each(['예약', '예약하기', '신청', '신청하기', '작성', '작성 완료', '올리기', '댓글 달기', 'Reserve', 'Book', 'Reply', 'Share', 'Post', 'Submit order'])(
    '[%s] → 참',
    (text) => {
      expect(checkFinalStep(button(text)).final, text).toBe(true);
    },
  );

  it('Confirm, Apply는 버튼만 있으면 참, GET 폼(검색·거르기)을 보내면 거짓', () => {
    expect(checkFinalStep(button('Confirm')).final).toBe(true);
    expect(checkFinalStep(button('Apply')).final).toBe(true);
    const filter = form({ action: 'https://shop.example.test/search', method: 'get', inputs: [field({ name: 'q' })] });
    expect(checkFinalStep(button('Apply', { type: 'submit', form: filter }))).toEqual({ final: false });
    expect(checkFinalStep(button('Confirm', { type: 'submit', form: filter }))).toEqual({ final: false });
  });

  it('[완료]는 GET이 아닌 폼을 보낼 때만 참이다', () => {
    expect(checkFinalStep(button('완료', { type: 'submit', form: form({ method: 'post' }) }))).toEqual({ final: true, why: 'word:완료' });
    expect(checkFinalStep(button('편집 완료', { type: 'submit', form: form({ method: 'post' }) })).final).toBe(true);
    expect(checkFinalStep(button('완료'))).toEqual({ final: false });
    expect(checkFinalStep(button('완료', { type: 'submit', form: form({ method: 'get' }) }))).toEqual({ final: false });
  });

  it('예약·신청은 글 전체가 그 말일 때만 본다(예약 안내, 신청 방법은 거짓)', () => {
    for (const text of ['예약 안내', '예약 내역', '신청 방법', '작성자']) expect(checkFinalStep(button(text)), text).toEqual({ final: false });
  });

  it.each(['/reservations', '/api/booking', '/comments', '/review/new', '/approve', '/confirm', '/graphql', '/api/order', '/pay/ready'])(
    'GET이 아닌 폼 action %s → 참',
    (path) => {
      expect(checkFinalStep(button('다음', { form: form({ action: `https://shop.example.test${path}`, method: 'post' }) })).final, path).toBe(true);
    },
  );

  it('GET 폼 action은 새 마디(review, book 등)를 보지 않는다', () => {
    const search = (path: string) => form({ action: `https://shop.example.test${path}`, method: 'get', inputs: [field({ name: 'q' })] });
    expect(checkFinalStep(button('검색', { type: 'submit', form: search('/reviews') }))).toEqual({ final: false });
    expect(checkFinalStep(button('검색', { type: 'submit', form: search('/books') }))).toEqual({ final: false });
  });

  it('글자 없는 아이콘 버튼이 GET이 아닌 폼을 보내면 참', () => {
    expect(checkFinalStep(el({ tag: 'button', type: 'submit', form: form({ method: 'post' }) }))).toEqual({ final: true, why: 'icon-only' });
    expect(checkFinalStep(el({ tag: 'button', type: 'submit', form: form({ method: 'get' }) }))).toEqual({ final: false });
  });
});

describe('isFinalStepRequest: AI 동작 중 GET이 아닌 요청', () => {
  it.each([
    'https://shop.example.test/api/reservations',
    'https://shop.example.test/booking',
    'https://shop.example.test/v1/comments',
    'https://shop.example.test/reviews',
    'https://shop.example.test/approve',
    'https://shop.example.test/confirm',
    'https://shop.example.test/graphql',
    'https://shop.example.test/api/order',
    'https://shop.example.test/payment',
    'https://shop.example.test/checkout',
    'https://board.example.test/post/submit',
  ])('%s → 참', (url) => {
    expect(isFinalStepRequest(url)).toBe(true);
  });

  it.each(['https://shop.example.test/api/search', 'https://shop.example.test/cart/add', 'https://shop.example.test/log'])('%s → 거짓', (url) => {
    expect(isFinalStepRequest(url)).toBe(false);
  });
});

describe('여러 단계 폼의 중간은 막지 않는다', () => {
  it('POST /reserve/step2의 [다음] → 거짓, /reservations/new → 참', () => {
    const at = (path: string) => form({ action: `https://shop.example.test${path}`, method: 'post' });
    expect(checkFinalStep(button('다음', { type: 'submit', form: at('/reserve/step2') }))).toEqual({ final: false });
    expect(isFinalStepRequest('https://shop.example.test/reserve/step2')).toBe(false);
    expect(checkFinalStep(button('다음', { type: 'submit', form: at('/reservations/new') })).final).toBe(true);
    expect(isFinalStepRequest('https://shop.example.test/api/comments/12')).toBe(true);
  });
});
