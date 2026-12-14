import { describe, expect, it } from 'vitest';
import { findWord } from '../src/words';

describe('findWord', () => {
  it('한글은 띄어쓰기를 지우고 찾는다', () => {
    expect(findWord('예약 확 정', ['예약 확정'])).toBe('예약 확정');
    expect(findWord('지금 결제하기', ['결제'])).toBe('결제');
    expect(findWord('예약신청', ['예약 신청'])).toBe('예약 신청');
  });

  it('영문은 낱말 단위로 찾는다(Pay는 찾고 Payment·display는 안 찾음)', () => {
    expect(findWord('Pay', ['Pay'])).toBe('Pay');
    expect(findWord('pay now', ['Pay'])).toBe('Pay');
    expect(findWord('Payment history', ['Pay'])).toBeNull();
    expect(findWord('display', ['Pay'])).toBeNull();
  });

  it('여러 낱말 영문은 사이 기호를 띄어쓰기로 본다', () => {
    expect(findWord('Book-now!', ['Book now'])).toBe('Book now');
    expect(findWord('PLACE  ORDER', ['Place order'])).toBe('Place order');
  });

  it('목록 순서대로 처음 찾은 말을 준다', () => {
    expect(findWord('로그인 후 결제', ['결제', '로그인'])).toBe('결제');
  });

  it('없으면 null', () => {
    expect(findWord('예약 안내', ['예약 확정', 'Pay'])).toBeNull();
    expect(findWord('', ['Pay'])).toBeNull();
  });
});
