// 누르기 검사와 입력 칸 검사. 브라우저 없이 요소 정보만으로 본다.
import { describe, expect, it } from 'vitest';
import { BLOCKED_CLICK_WORDS, checkClickTarget, isSearchForm } from '../../src/browser/click-guard';
import { isSearchInput, isSecretInput } from '../../src/browser/input-guard';
import type { ElementInfo, FormInfo, InputInfo } from '../../src/browser/runner';

const input = (over: Partial<InputInfo> = {}): InputInfo => ({
  tag: 'input',
  type: 'text',
  role: null,
  name: null,
  id: null,
  placeholder: null,
  autocomplete: null,
  ariaLabel: null,
  ...over,
});

const el = (over: Partial<ElementInfo> = {}): ElementInfo => ({
  ...input({ tag: 'button', type: 'button' }),
  ref: 'e1',
  text: '',
  value: null,
  title: null,
  href: null,
  x: 10,
  y: 10,
  form: null,
  ...over,
});

const searchForm: FormInfo = { role: 'search', action: 'https://a.example.test/search', method: 'get', inputs: [input({ type: 'search', name: 'q' })] };

describe('누르기 검사', () => {
  it('막는 말이 글자·aria-label·value·title 어디에 있어도 거부한다', () => {
    expect(checkClickTarget(el({ text: '예약 하기' })).ok).toBe(false);
    expect(checkClickTarget(el({ ariaLabel: '회원 가입' })).ok).toBe(false);
    expect(checkClickTarget(el({ tag: 'input', type: 'button', value: 'Book now' })).ok).toBe(false);
    expect(checkClickTarget(el({ title: 'Sign in' })).ok).toBe(false);
    expect(checkClickTarget(el({ text: 'PAY' })).ok).toBe(false);
    for (const word of BLOCKED_CLICK_WORDS) expect(checkClickTarget(el({ text: word })).ok, word).toBe(false);
  });

  it('비슷하지만 다른 말은 허용한다', () => {
    for (const text of ['예약 안내 보기', '영업시간', 'Payment info', 'display', '메뉴 보기', '검색']) {
      expect(checkClickTarget(el({ text })).ok, text).toBe(true);
    }
  });

  it('보내기 버튼은 검색 폼일 때만 허용한다', () => {
    expect(checkClickTarget(el({ type: 'submit', text: '검색', form: searchForm })).ok).toBe(true);
    const plainSearch = { ...searchForm, role: null };
    expect(checkClickTarget(el({ type: null, text: '찾기', form: plainSearch })).ok).toBe(true);
    const loginForm: FormInfo = { role: null, action: null, method: 'post', inputs: [input({ name: 'q' }), input({ type: 'password' })] };
    expect(checkClickTarget(el({ type: 'submit', text: '확인', form: loginForm }))).toEqual({ ok: false, reason: 'click:submit-not-search' });
    const other: FormInfo = { role: null, action: null, method: 'get', inputs: [input({ name: 'nickname' })] };
    expect(checkClickTarget(el({ type: 'submit', text: '확인', form: other })).ok).toBe(false);
  });

  it('비밀번호 칸이 있는 폼은 검색 폼이 아니다', () => {
    expect(isSearchForm(searchForm)).toBe(true);
    expect(isSearchForm({ ...searchForm, inputs: [...searchForm.inputs, input({ type: 'password' })] })).toBe(false);
    expect(isSearchForm(null)).toBe(false);
  });

  it('폼 밖의 버튼은 보내기 버튼이 아니다', () => {
    expect(checkClickTarget(el({ type: null, text: '더 보기' })).ok).toBe(true);
  });

  it('링크 주소가 주소 검사에 걸리면 거부한다', () => {
    expect(checkClickTarget(el({ tag: 'a', type: null, text: '여기', href: 'https://a.example.test/member/login' }))).toEqual({
      ok: false,
      reason: 'url:blocked-path',
    });
    expect(checkClickTarget(el({ tag: 'a', type: null, text: '지도', href: 'https://map.example.test/' })).ok).toBe(true);
  });
});

describe('입력 칸 검사', () => {
  it('검색창으로 보는 칸', () => {
    expect(isSearchInput(input({ type: 'search' }))).toBe(true);
    expect(isSearchInput(input({ role: 'searchbox' }))).toBe(true);
    expect(isSearchInput(input({ type: null, name: 'q' }))).toBe(true);
    expect(isSearchInput(input({ id: 'searchKeyword' }))).toBe(true);
    expect(isSearchInput(input({ placeholder: '장소 검색' }))).toBe(true);
    expect(isSearchInput(input({ name: 'query' }))).toBe(true);
  });

  it('검색창이 아닌 칸', () => {
    expect(isSearchInput(input({ name: 'nickname' }))).toBe(false);
    expect(isSearchInput(input({ type: 'password', name: 'q' }))).toBe(false);
    expect(isSearchInput(input({ type: 'email', name: 'search' }))).toBe(false);
    expect(isSearchInput(input({ type: 'tel' }))).toBe(false);
    expect(isSearchInput(input({ name: 'q', autocomplete: 'cc-number' }))).toBe(false);
    expect(isSearchInput(input({ tag: 'textarea', type: null, name: 'search' }))).toBe(false);
  });

  it('비밀번호·이메일·전화·카드 칸은 늘 막는다', () => {
    expect(isSecretInput(input({ type: 'password' }))).toBe(true);
    expect(isSecretInput(input({ name: 'user_email' }))).toBe(true);
    expect(isSecretInput(input({ placeholder: '휴대폰 번호' }))).toBe(true);
    expect(isSecretInput(input({ name: 'cardNumber' }))).toBe(true);
    expect(isSecretInput(input({ name: 'q' }))).toBe(false);
  });
});
