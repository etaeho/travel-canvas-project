// 광고 판단(05의 4-4절). 참이면 그 페이지는 근거로 쓰지 않는다.

/** 이 낱말 중 하나가 본문에 있으면 광고다. 공백은 빼고 비교한다 */
const SPONSORED_MARKS = [
  '광고',
  '협찬',
  '체험단',
  '소정의원고료',
  '원고료를지원받',
  '제품을제공받',
  '업체로부터제공',
];

/**
 * 메뉴에 흔한 "광고 문의" 같은 말. 광고 표시가 아니므로 찾기 전에 지운다.
 * 이 말을 지운 뒤에도 "광고"가 남아 있으면 광고로 본다.
 * 잘못 광고로 보면 상태가 낮아질 뿐이라, 지우는 말은 좁게 둔다.
 */
const MENU_PHRASES = ['광고문의', '광고·제휴', '광고/제휴', '광고및제휴', '광고제휴'];

export function isSponsored(text: string): boolean {
  let t = text.replace(/\s+/g, '');
  for (const phrase of MENU_PHRASES) t = t.split(phrase).join('');
  return SPONSORED_MARKS.some((mark) => t.includes(mark));
}
