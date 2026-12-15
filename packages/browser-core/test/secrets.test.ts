import { describe, expect, it } from 'vitest';
import { MASK, looksLikeCardNumber, maskSecretText } from '../src/secrets';

describe('looksLikeCardNumber: 06의 BT04 완료 확인 ①', () => {
  it('띄어 쓴 카드 번호, - 로 이은 카드 번호 → 참', () => {
    expect(looksLikeCardNumber('4111 1111 1111 1111')).toBe(true);
    expect(looksLikeCardNumber('4111-1111-1111-1111')).toBe(true);
    expect(looksLikeCardNumber('4111111111111111')).toBe(true);
  });

  it('Luhn이 틀린 16자리 → 거짓', () => {
    expect(looksLikeCardNumber('4111 1111 1111 1112')).toBe(false);
  });

  it('전화번호 → 거짓', () => {
    expect(looksLikeCardNumber('010-1234-5678')).toBe(false);
  });

  it('13~19자리만 본다', () => {
    expect(looksLikeCardNumber('4222222222222')).toBe(true); // 13자리, Luhn 맞음
    expect(looksLikeCardNumber('42')).toBe(false);
    expect(looksLikeCardNumber('')).toBe(false);
  });

  it('글 중간에 있어도 찾는다', () => {
    expect(looksLikeCardNumber('제 카드는 4111 1111 1111 1111 입니다')).toBe(true);
  });

  it('날짜·가격 → 거짓', () => {
    expect(looksLikeCardNumber('2026-12-20')).toBe(false);
    expect(looksLikeCardNumber('1,234,000원')).toBe(false);
  });
});

describe('maskSecretText', () => {
  it('가린 자리는 [가림]', () => {
    expect(MASK).toBe('[가림]');
  });

  it('카드 번호가 글 중간에 있어도 가린다', () => {
    const out = maskSecretText('결제 카드 4111-1111-1111-1111 로 결제했습니다');
    expect(out).toBe('결제 카드 [가림] 로 결제했습니다');
    expect(out).not.toContain('4111');
  });

  it('카드 번호 뒤에 숫자가 이어져도 카드 번호만 가린다', () => {
    const out = maskSecretText('4111 1111 1111 1111 2026');
    expect(out).not.toContain('4111');
    expect(out).toContain('2026');
  });

  it('② 인증번호 482913을 가린다', () => {
    const out = maskSecretText('인증번호 482913 입력');
    expect(out).not.toContain('482913');
    expect(out).toBe('인증번호 [가림] 입력');
  });

  it.each([
    ['인증번호는 1234입니다', '1234'],
    ['OTP: 99887766', '99887766'],
    ['otp 55667', '55667'],
    ['보안코드 [ 4821 ]', '4821'],
    ['Your verification code is 731942.', '731942'],
    ['인증 번호: 246810', '246810'],
  ])('인증번호 낱말 뒤 숫자를 가린다: %s', (text, secret) => {
    expect(maskSecretText(text)).not.toContain(secret);
  });

  it('낱말 뒤 20자를 넘어선 숫자는 그대로 둔다', () => {
    const text = '인증번호를 받으려면 아래 버튼을 눌러 주세요. 문의 1588';
    expect(maskSecretText(text)).toBe(text);
  });

  it('4~8자리만 가린다', () => {
    expect(maskSecretText('인증번호 123')).toBe('인증번호 123');
    expect(maskSecretText('인증번호 123456789')).toBe('인증번호 123456789');
  });

  it('날짜 2026-12-20, 가격 1,234,000원은 가리지 않는다', () => {
    const text = '방문일 2026-12-20, 금액 1,234,000원, 전화 010-1234-5678';
    expect(maskSecretText(text)).toBe(text);
  });

  it('보통 글은 그대로', () => {
    expect(maskSecretText('경주 대릉원 09:00~22:00')).toBe('경주 대릉원 09:00~22:00');
  });
});

describe('maskSecretText: 더 넓힌 모양(검수 지적 6)', () => {
  it.each([
    ['점으로 이은 카드 번호', '카드 4111.1111.1111.1111 입니다', '4111'],
    ['여러 칸 띄운 카드 번호', '카드 4111  1111   1111  1111', '4111'],
    ['전각 숫자 카드 번호', '카드 ４１１１ １１１１ １１１１ １１１１', '４１１１'],
    ['Your code is', 'Your code is 123456', '123456'],
    ['코드: 숫자', '코드: 482913', '482913'],
    ['인증번호 숫자', '인증번호 482913', '482913'],
    ['숫자 뒤에 낱말', '482913 is your verification code', '482913'],
    ['전각 숫자 인증번호', '인증번호 ４８２９１３', '４８２９１３'],
    ['인증 코드', '인증 코드는 7731 입니다', '7731'],
  ])('%s', (_name, text, secret) => {
    expect(maskSecretText(text)).not.toContain(secret);
  });

  it('카드 번호 모양 글은 점·전각으로 써도 찾는다', () => {
    expect(looksLikeCardNumber('4111.1111.1111.1111')).toBe(true);
    expect(looksLikeCardNumber('４１１１１１１１１１１１１１１１')).toBe(true);
  });

  it('날짜·가격·전화는 그대로 둔다', () => {
    const text = '방문일 2026.12.20, 금액 1,234,000원, 전화 010-1234-5678';
    expect(maskSecretText(text)).toBe(text);
  });
});
