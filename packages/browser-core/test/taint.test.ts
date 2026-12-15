// 다른 사이트로 흘려보내기 막기의 낱말 고르기(검수 지적 7).
import { describe, expect, it } from 'vitest';
import { containsToken, distinctiveTokens } from '../src/taint';

describe('distinctiveTokens', () => {
  it('숫자가 든 8자 넘는 낱말, 이메일을 고른다', () => {
    const tokens = distinctiveTokens('예약 번호 FAKE-0001X 와 a.person@example.test, 주문 AB12CD34EF');
    expect(tokens).toEqual(expect.arrayContaining(['FAKE-0001X', 'a.person@example.test', 'AB12CD34EF']));
  });

  it('날짜·시각·짧은 숫자·보통 낱말은 고르지 않는다', () => {
    expect(distinctiveTokens('방문일 2026-12-20 10:30, 2026.12.20, 금액 1,234,000원, reservation, 12345')).toEqual([]);
  });
});

describe('containsToken', () => {
  it('주소의 퍼센트 인코딩과 대소문자를 풀어 찾는다', () => {
    expect(containsToken('https://evil.example.test/?d=a.person%40example.test', ['a.person@example.test'])).toBe('a.person@example.test');
    expect(containsToken('https://evil.example.test/?d=fake-0001x', ['FAKE-0001X'])).toBe('FAKE-0001X');
    expect(containsToken('https://evil.example.test/?d=hello', ['FAKE-0001X'])).toBeNull();
  });
});
