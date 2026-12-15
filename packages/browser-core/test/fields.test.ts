import { describe, expect, it } from 'vitest';
import type { InputInfo } from '../src/elements';
import { classifyField, isCardField, isSearchField } from '../src/fields';

function input(over: Partial<InputInfo> = {}): InputInfo {
  return {
    tag: 'input',
    type: 'text',
    role: null,
    name: null,
    id: null,
    placeholder: null,
    autocomplete: null,
    ariaLabel: null,
    ...over,
  };
}

describe('classifyField: 06의 BT03 완료 확인 ①', () => {
  it('비밀번호 칸 → secret', () => {
    expect(classifyField(input({ type: 'password' }))).toBe('secret');
  });

  it('cc-number, one-time-code → secret', () => {
    expect(classifyField(input({ autocomplete: 'cc-number' }))).toBe('secret');
    expect(classifyField(input({ autocomplete: 'one-time-code' }))).toBe('secret');
  });

  it('이름 card_no → secret', () => {
    expect(classifyField(input({ name: 'card_no' }))).toBe('secret');
  });

  it('placeholder "인증번호" → secret', () => {
    expect(classifyField(input({ placeholder: '인증번호' }))).toBe('secret');
  });

  it('type=email → email, type=tel → tel, type=file → file', () => {
    expect(classifyField(input({ type: 'email' }))).toBe('email');
    expect(classifyField(input({ type: 'tel' }))).toBe('tel');
    expect(classifyField(input({ type: 'file' }))).toBe('file');
  });

  it('검색창 → search', () => {
    expect(classifyField(input({ type: 'search' }))).toBe('search');
    expect(classifyField(input({ name: 'q' }))).toBe('search');
    expect(classifyField(input({ placeholder: '장소 검색' }))).toBe('search');
  });
});

describe('classifyField: 04의 5-2절 비밀 칸 규칙', () => {
  it.each(['current-password', 'new-password', 'one-time-code', 'cc-number', 'cc-exp', 'cc-csc', 'cc-name'])(
    'autocomplete %s → secret',
    (autocomplete) => {
      expect(classifyField(input({ autocomplete }))).toBe('secret');
    },
  );

  it.each(['password', 'passwd', 'pw', 'otp', 'card', 'cvc', 'cvv', 'userPassword', 'otpCode', 'card-number'])('이름 %s → secret', (name) => {
    expect(classifyField(input({ name }))).toBe('secret');
  });

  it.each(['비밀번호', '카드 번호', '인증번호 6자리', '보안코드', '유효기간(MM/YY)', '비밀번호입력'])('placeholder "%s" → secret', (placeholder) => {
    expect(classifyField(input({ placeholder }))).toBe('secret');
  });

  it('id, aria-label에서도 찾는다', () => {
    expect(classifyField(input({ id: 'cvcInput' }))).toBe('secret');
    expect(classifyField(input({ ariaLabel: '카드 번호' }))).toBe('secret');
  });

  it('판단이 서지 않는 type=hidden은 secret', () => {
    expect(classifyField(input({ type: 'hidden' }))).toBe('secret');
    expect(classifyField(input({ type: 'hidden', name: 'token' }))).toBe('secret');
  });

  it('비밀 낱말이 있으면 type=email·tel보다 secret이 앞선다', () => {
    expect(classifyField(input({ type: 'tel', name: 'card_no' }))).toBe('secret');
  });
});

describe('classifyField: 이메일·전화는 비밀 칸이 아니다(종류만 알려 준다)', () => {
  it('이메일 낱말 → email', () => {
    expect(classifyField(input({ name: 'user_email' }))).toBe('email');
    expect(classifyField(input({ placeholder: '이메일 주소' }))).toBe('email');
    expect(classifyField(input({ autocomplete: 'email' }))).toBe('email');
  });

  it('전화 낱말 → tel', () => {
    expect(classifyField(input({ placeholder: '휴대폰 번호' }))).toBe('tel');
    expect(classifyField(input({ name: 'phone' }))).toBe('tel');
    expect(classifyField(input({ name: 'mobile' }))).toBe('tel');
    expect(classifyField(input({ autocomplete: 'tel-national' }))).toBe('tel');
  });
});

describe('classifyField: 보통 칸', () => {
  it('이름·날짜·인원 칸 → other', () => {
    expect(classifyField(input({ name: 'guest_name', placeholder: '이름' }))).toBe('other');
    expect(classifyField(input({ type: 'date', name: 'visit_date' }))).toBe('other');
    expect(classifyField(input({ type: 'number', name: 'people' }))).toBe('other');
    expect(classifyField(input({ tag: 'textarea', type: null, name: 'memo' }))).toBe('other');
  });

  it('짧은 비밀 낱말이 다른 말의 일부면 걸리지 않는다', () => {
    expect(classifyField(input({ name: 'pwa_mode' }))).toBe('other'); // pw
    expect(classifyField(input({ name: 'accept' }))).toBe('other'); // cc
  });
});

describe('isSearchField', () => {
  it('검색창', () => {
    expect(isSearchField(input({ type: 'search' }))).toBe(true);
    expect(isSearchField(input({ role: 'searchbox' }))).toBe(true);
    expect(isSearchField(input({ type: null, name: 'q' }))).toBe(true);
    expect(isSearchField(input({ id: 'searchKeyword' }))).toBe(true);
    expect(isSearchField(input({ tag: 'div', type: null, role: 'searchbox' }))).toBe(true);
  });

  it('비밀·이메일·전화·파일 칸은 검색창이 아니다', () => {
    expect(isSearchField(input({ type: 'password', name: 'q' }))).toBe(false);
    expect(isSearchField(input({ type: 'email', name: 'search' }))).toBe(false);
    expect(isSearchField(input({ type: 'tel' }))).toBe(false);
    expect(isSearchField(input({ name: 'q', autocomplete: 'cc-number' }))).toBe(false);
  });

  it('textarea와 이름 없는 칸은 검색창이 아니다', () => {
    expect(isSearchField(input({ tag: 'textarea', type: null, name: 'search' }))).toBe(false);
    expect(isSearchField(input({ name: 'nickname' }))).toBe(false);
  });
});

describe('classifyField: 라벨 글(BT08)', () => {
  it('라벨에 비밀 낱말이 있으면 secret', () => {
    expect(classifyField(input({ name: 'f1', label: '카드 번호' }))).toBe('secret');
    expect(classifyField(input({ name: 'f2', label: '비밀번호 확인' }))).toBe('secret');
    expect(classifyField(input({ name: 'f3', label: '인증번호 6자리' }))).toBe('secret');
  });

  it('라벨로 이메일·전화를 안다', () => {
    expect(classifyField(input({ name: 'f4', label: '이메일 주소' }))).toBe('email');
    expect(classifyField(input({ name: 'f5', label: '휴대폰 번호' }))).toBe('tel');
  });

  it('라벨로 카드 칸을 안다', () => {
    expect(isCardField(input({ name: 'f6', label: 'CVC' }))).toBe(true);
    expect(isCardField(input({ name: 'f7', label: '이름' }))).toBe(false);
  });
});

describe('classifyField: 비밀번호 비슷한 이름(검수 지적 4)', () => {
  it.each(['pwd', 'pass', 'passwd', 'user_pass', 'loginPwd', 'mbrPwd', 'userpw', 'loginpw', 'newpwd', 'secret', 'pin', 'user_pin', 'PIN'])('이름 %s → secret', (name) => {
    expect(classifyField(input({ name }))).toBe('secret');
  });

  it.each(['암호', '비번', 'PIN 번호', '간편 비번', '핀번호'])('라벨 "%s" → secret', (label) => {
    expect(classifyField(input({ name: 'f9', label }))).toBe('secret');
  });

  it('비슷하지만 다른 말은 걸리지 않는다', () => {
    for (const name of ['passenger_name', 'passport_no', 'compass', 'pinterest_url', 'spinner', 'pwa_mode', 'opinion']) {
      expect(classifyField(input({ name })), name).toBe('other');
    }
  });
});

describe('classifyField: 카드·인증 칸을 더 넓힘(검수 지적 6)', () => {
  it.each(['cvn', 'authCode', 'smsCode', 'code', 'verify_code', 'auth_no', 'expiry', 'card_expiry'])('이름 %s → secret', (name) => {
    expect(classifyField(input({ name }))).toBe('secret');
  });

  it.each(['주민등록번호', '주민번호', '인증 코드', '인증코드', 'SMS 코드'])('라벨 "%s" → secret', (label) => {
    expect(classifyField(input({ name: 'f7', label }))).toBe('secret');
  });

  it('쿠폰·우편 코드 같은 보통 코드 칸은 걸리지 않는다', () => {
    for (const name of ['promo_code', 'zip_code', 'postal_code', 'coupon_code', 'country_code']) expect(classifyField(input({ name })), name).toBe('other');
    expect(classifyField(input({ name: 'f8', label: '할인 코드' }))).toBe('other');
  });

  it('네 칸으로 나눈 카드 번호(maxlength=4 칸이 셋 이상) → 각 칸이 secret, 카드 칸', () => {
    const parts = [1, 2, 3, 4].map((n) => input({ name: `num${n}`, maxLength: 4 }));
    const form = { role: null, action: 'https://pay.example.test/next', method: 'post', inputs: parts };
    for (const part of parts) {
      const el = { ...part, ref: null, text: '', value: null, title: null, href: null, x: 0, y: 0, form };
      expect(classifyField(el), part.name ?? '').toBe('secret');
      expect(isCardField(el)).toBe(true);
    }
  });

  it('세 칸으로 나눈 전화번호(3·4·4)는 카드가 아니다', () => {
    const parts = [3, 4, 4].map((n, i) => input({ name: `phone${i + 1}`, maxLength: n }));
    const form = { role: null, action: 'https://shop.example.test/next', method: 'post', inputs: parts };
    const el = { ...parts[1]!, ref: null, text: '', value: null, title: null, href: null, x: 0, y: 0, form };
    expect(classifyField(el)).toBe('tel');
    expect(isCardField(el)).toBe(false);
  });
});
