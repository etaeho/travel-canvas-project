// 글에서 낱말 찾기. 누르기 검사와 마지막 단계 판단이 같이 쓴다.

/**
 * words 가운데 text에 들어 있는 첫 말을 준다. 없으면 null.
 * 한글이 든 말은 띄어쓰기를 모두 지우고 찾는다('예약 확 정'에서 '예약 확정'을 찾는다).
 * 영문은 낱말 단위로 찾는다(Pay는 찾고 Payment·display는 찾지 않는다).
 */
export function findWord(text: string, words: readonly string[]): string | null {
  const squashed = text.replace(/\s+/g, '');
  const spaced = ` ${text.toLowerCase().replace(/[^a-z0-9가-힣]+/g, ' ')} `;
  for (const word of words) {
    if (/[가-힣]/.test(word)) {
      if (squashed.includes(word.replace(/\s+/g, ''))) return word;
    } else if (spaced.includes(` ${word.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `)) {
      return word;
    }
  }
  return null;
}
