import { describe, expect, it } from 'vitest';
import { checkUrl, classifyUrl, isFinalStepPath } from '../src/url-guard';
import {
  ALLOWED_SCHEMES,
  BLOCKED_HOSTS,
  BLOCKED_HOST_FIRST_LABELS,
  BLOCKED_PATH_SUBSTRINGS,
  BLOCKED_PATH_TOKEN_PREFIXES,
  FINAL_STEP_PATH_SUBSTRINGS,
  FINAL_STEP_PATH_TOKEN_PREFIXES,
  INTERNAL_HOST_SUFFIXES,
  LOGIN_HOSTS,
  LOGIN_HOST_FIRST_LABELS,
  LOGIN_PATH_SUBSTRINGS,
  LOGOUT_PATH_SUBSTRINGS,
  SIGNUP_PATH_SUBSTRINGS,
  SIGNUP_PATH_TOKEN_PREFIXES,
} from '../src/url-lists';

const base = 'https://shop.example.test';

describe('classifyUrl: 뜻별로 나눈다', () => {
  it.each([
    ['/login', 'login'],
    ['/member/login.do', 'login'],
    ['/sign-in', 'login'],
    ['/로그인', 'login'],
    ['/signup', 'signup'],
    ['/register', 'signup'],
    ['/join', 'signup'],
    ['/member/join_form', 'signup'],
    ['/회원가입', 'signup'],
    ['/logout', 'logout'],
    ['/checkout', 'final-step'],
    ['/payment', 'final-step'],
    ['/booking/confirm', 'final-step'],
    ['/reserve/submit', 'final-step'],
    ['/결제', 'final-step'],
  ])('%s → %s', (path, expected) => {
    expect(classifyUrl(`${base}${path}`)).toBe(expected);
  });

  it('③ 06의 BT01 완료 확인', () => {
    expect(classifyUrl(`${base}/login`)).toBe('login');
    expect(classifyUrl(`${base}/signup`)).toBe('signup');
    expect(classifyUrl(`${base}/logout`)).toBe('logout');
    expect(classifyUrl(`${base}/checkout`)).toBe('final-step');
    expect(classifyUrl('http://10.0.0.1/')).toBe('private-address');
    expect(classifyUrl(`${base}/search?q=login`)).toBe('ok');
  });

  it('로그인 호스트는 login', () => {
    expect(classifyUrl('https://accounts.kakao.com/')).toBe('login');
    expect(classifyUrl('https://login.example.test/')).toBe('login');
  });

  it('거부 이유를 그대로 준다', () => {
    expect(classifyUrl('javascript:alert(1)')).toBe('scheme');
    expect(classifyUrl('http://localhost/')).toBe('private-address');
    expect(classifyUrl('그냥 글자')).toBe('bad-url');
    expect(classifyUrl(`${base}/%E0%A4%A`)).toBe('bad-url');
  });

  it('짧은 마디(pay, order)는 classifyUrl에서 보지 않는다: 주문 내역을 보는 일까지 막지 않는다', () => {
    expect(classifyUrl(`${base}/orders`)).toBe('ok');
    expect(classifyUrl(`${base}/pay`)).toBe('ok');
  });

  it('여러 뜻이 겹치면 더 조심할 쪽을 고른다(마지막 단계 > 로그아웃 > 가입 > 로그인)', () => {
    expect(classifyUrl(`${base}/login/checkout`)).toBe('final-step');
    expect(classifyUrl(`${base}/login/logout`)).toBe('logout');
    expect(classifyUrl(`${base}/login/register`)).toBe('signup');
    expect(classifyUrl('https://login.example.test/checkout')).toBe('final-step');
  });

  it('classifyUrl이 ok가 아니면 checkUrl도 막는다', () => {
    const urls = [
      `${base}/login`,
      `${base}/signup`,
      `${base}/logout`,
      `${base}/checkout`,
      'http://10.0.0.1/',
      'https://accounts.google.com/',
      'file:///etc/passwd',
      `${base}/%E0%A4%A`,
    ];
    for (const url of urls) {
      expect(classifyUrl(url), url).not.toBe('ok');
      expect(checkUrl(url).ok, url).toBe(false);
    }
  });
});

describe('isFinalStepPath', () => {
  it('④ /orders: strict면 거짓, strict가 아니면 참', () => {
    expect(isFinalStepPath('/orders', { strict: true })).toBe(false);
    expect(isFinalStepPath('/orders', { strict: false })).toBe(true);
  });

  it('긴 경로는 strict에서도 참', () => {
    expect(isFinalStepPath('/checkout', { strict: true })).toBe(true);
    expect(isFinalStepPath('/post/booking/confirm', { strict: true })).toBe(true);
    expect(isFinalStepPath('/CheckOut', { strict: true })).toBe(true);
    expect(isFinalStepPath('/%EA%B2%B0%EC%A0%9C', { strict: true })).toBe(true); // 결제
  });

  it('짧은 마디는 마디 앞에서만 찾는다', () => {
    expect(isFinalStepPath('/pay', { strict: false })).toBe(true);
    expect(isFinalStepPath('/payments/3', { strict: false })).toBe(true);
    expect(isFinalStepPath('/display/1', { strict: false })).toBe(false);
    expect(isFinalStepPath('/border', { strict: false })).toBe(false);
  });

  it('보통 경로는 거짓', () => {
    expect(isFinalStepPath('/reserve-guide', { strict: false })).toBe(false);
    expect(isFinalStepPath('/', { strict: false })).toBe(false);
  });

  it('풀 수 없는 경로는 판단이 서지 않으니 참', () => {
    expect(isFinalStepPath('/%E0%A4%A', { strict: true })).toBe(true);
  });
});

describe('주소 목록 나누기: 빠진 항목이 없다', () => {
  // 나누기 전 워커 blocked-urls.ts의 목록(2026-12-14 기준) 그대로.
  const OLD_PATH_SUBSTRINGS = [
    'login', 'log-in', 'log_in', 'signin', 'sign-in', 'sign_in',
    'signup', 'sign-up', 'sign_up', 'register', 'logout',
    'payment', 'checkout', 'booking/confirm', 'reserve/submit',
    '로그인', '회원가입', '결제',
  ];
  const OLD_PATH_TOKEN_PREFIXES = ['join', 'pay', 'order'];
  const OLD_HOSTS = ['nid.naver.com', 'accounts.kakao.com', 'accounts.google.com'];
  const OLD_HOST_FIRST_LABELS = ['login', 'logins', 'signin', 'auth', 'accounts'];
  const OLD_INTERNAL = ['localhost', 'local', 'internal', 'lan', 'home.arpa'];
  const OLD_SCHEMES = ['http:', 'https:'];

  const sorted = (xs: readonly string[]) => [...xs].sort();

  it('경로 말은 로그인·가입·로그아웃·마지막 단계 중 한 곳에만 있다', () => {
    const parts = [LOGIN_PATH_SUBSTRINGS, SIGNUP_PATH_SUBSTRINGS, LOGOUT_PATH_SUBSTRINGS, FINAL_STEP_PATH_SUBSTRINGS];
    const all = parts.flat();
    expect(sorted(all)).toEqual(sorted(OLD_PATH_SUBSTRINGS));
    expect(new Set(all).size).toBe(all.length);
  });

  it('짧은 마디는 가입·마지막 단계 중 한 곳에만 있다', () => {
    const all = [...SIGNUP_PATH_TOKEN_PREFIXES, ...FINAL_STEP_PATH_TOKEN_PREFIXES];
    expect(sorted(all)).toEqual(sorted(OLD_PATH_TOKEN_PREFIXES));
    expect(new Set(all).size).toBe(all.length);
  });

  it('호스트·내부망·스킴 목록이 그대로다', () => {
    expect(sorted(LOGIN_HOSTS)).toEqual(sorted(OLD_HOSTS));
    expect(sorted(LOGIN_HOST_FIRST_LABELS)).toEqual(sorted(OLD_HOST_FIRST_LABELS));
    expect(sorted(INTERNAL_HOST_SUFFIXES)).toEqual(sorted(OLD_INTERNAL));
    expect(sorted(ALLOWED_SCHEMES)).toEqual(sorted(OLD_SCHEMES));
  });

  it('워커가 쓰던 합친 이름도 예전 목록과 같다', () => {
    expect(sorted(BLOCKED_PATH_SUBSTRINGS)).toEqual(sorted(OLD_PATH_SUBSTRINGS));
    expect(sorted(BLOCKED_PATH_TOKEN_PREFIXES)).toEqual(sorted(OLD_PATH_TOKEN_PREFIXES));
    expect(sorted(BLOCKED_HOSTS)).toEqual(sorted(OLD_HOSTS));
    expect(sorted(BLOCKED_HOST_FIRST_LABELS)).toEqual(sorted(OLD_HOST_FIRST_LABELS));
  });
});
