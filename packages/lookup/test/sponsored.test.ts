import { describe, expect, it } from 'vitest';
import { isSponsored } from '../src/index';

describe('isSponsored', () => {
  it('"소정의 원고료를 받아 작성" 본문은 광고다', () => {
    expect(isSponsored('이 글은 업체에서 소정의 원고료를 받아 작성했습니다.')).toBe(true);
  });

  it.each(['협찬', '체험단', '원고료를 지원받', '제품을 제공받', '업체로부터 제공', '광고'])(
    '"%s" 표시가 있으면 광고다',
    (word) => {
      expect(isSponsored(`맛있게 먹었다. ${word} 글입니다.`)).toBe(true);
    },
  );

  it('표시 낱말 사이의 공백, 줄바꿈, 전각 공백 차이는 무시한다', () => {
    expect(isSponsored('소정의\n원고료를  받았습니다')).toBe(true);
    expect(isSponsored('제품을　제공받아 써 보았습니다')).toBe(true);
  });

  it('평범한 후기는 광고가 아니다', () => {
    expect(isSponsored('부모님과 다녀왔다. 주차장이 넓고 길이 평평했다.')).toBe(false);
  });

  it('메뉴에 "광고 문의"만 있으면 광고가 아니다', () => {
    const page = '홈\n지역 소식\n광고 문의\n제휴 안내\n\n부모님과 다녀왔다. 길이 평평했다.';
    expect(isSponsored(page)).toBe(false);
    expect(isSponsored('광고문의 | 광고·제휴 | 광고/제휴 문의')).toBe(false);
  });

  it('"광고 문의" 메뉴가 있어도 본문에 광고 표시가 따로 있으면 광고다', () => {
    expect(isSponsored('광고 문의\n\n이 글은 광고를 포함하고 있습니다.')).toBe(true);
    expect(isSponsored('광고 문의\n\n체험단으로 다녀왔습니다.')).toBe(true);
  });
});
