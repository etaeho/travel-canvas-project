// 다른 사이트로 흘려보내기 막기(검수 지적 7). 순수 함수다.
// read_page가 준 글에서 눈에 띄는 값(숫자가 든 긴 낱말, 이메일)을 골라 기억한다.
// AI가 다른 사이트로 가는 주소나 다른 사이트에 쓰는 글에 그 값을 넣으면 사람에게 묻는다.
// 값을 바꿔 쓰거나(인코딩, 나눠 쓰기) 일부만 넣으면 찾지 못한다. 완전히 막는 장치가 아니다.

/** 고를 낱말의 최소 길이 */
export const MIN_TOKEN_CHARS = 8;

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const WORD = /[A-Za-z0-9][A-Za-z0-9_\-.]*[A-Za-z0-9]/g;
/** 날짜(2026-12-20, 2026.12.20)와 시각은 고르지 않는다. 여러 사이트에서 흔히 같이 쓴다 */
const DATE_LIKE = /^\d{2,4}[-./]\d{1,2}[-./]\d{1,4}$/;

/** 글에서 눈에 띄는 값을 고른다. 숫자가 든 8자 넘는 낱말과 이메일 */
export function distinctiveTokens(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(EMAIL)) out.add(m[0]);
  const withoutEmails = text.replace(EMAIL, ' ');
  for (const m of withoutEmails.matchAll(WORD)) {
    const word = m[0];
    if (word.length < MIN_TOKEN_CHARS) continue;
    if (!/\d/.test(word)) continue;
    if (DATE_LIKE.test(word)) continue;
    // 숫자만 있으면 10자부터 본다(8자리 날짜 20261220 같은 것을 빼려고)
    if (/^[\d.\-]+$/.test(word) && word.replace(/\D/g, '').length < 10) continue;
    out.add(word);
  }
  return [...out];
}

/** 찾기 좋게 푼 글. 퍼센트 인코딩과 +를 풀고 소문자로 */
function searchable(text: string): string {
  let current = text.replace(/\+/g, ' ');
  for (let i = 0; i < 3; i++) {
    try {
      const next = decodeURIComponent(current);
      if (next === current) break;
      current = next;
    } catch {
      break;
    }
  }
  return current.toLowerCase();
}

/** 글(주소 포함)에 기억한 값이 들어 있으면 그 값. 없으면 null */
export function containsToken(text: string, tokens: Iterable<string>): string | null {
  const hay = searchable(text);
  for (const token of tokens) if (hay.includes(token.toLowerCase())) return token;
  return null;
}
