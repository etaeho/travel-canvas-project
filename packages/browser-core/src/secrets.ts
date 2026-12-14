// 글 속 비밀값 가리기(02의 B-F12, 04의 5-2절). 순수 함수다.
// 모든 도구 결과는 마지막에 maskSecretText를 한 번 더 거친다(05의 4-1절 7).

/** 가린 자리에 넣는 글 */
export const MASK = '[가림]';

/** 숫자 덩어리와 사이 기호(공백 하나 또는 - 하나)가 이어진 것 */
const DIGIT_RUN = /\d+(?:[ -]\d+)*/g;

/** 카드 번호 자릿수 */
const CARD_MIN_DIGITS = 13;
const CARD_MAX_DIGITS = 19;

/** 인증번호 낱말. 이 뒤 20자 안의 4~8자리 숫자를 가린다 */
const OTP_PATTERN = /(인증\s*번호|otp|보안\s*코드|verification\s+code)([^]{0,20}?)(?<!\d)(\d{4,8})(?!\d)/giu;

/** Luhn 검사 숫자가 맞는가 */
function luhnOk(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = digits.charCodeAt(digits.length - 1 - i) - 48;
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

const isCard = (digits: string) =>
  digits.length >= CARD_MIN_DIGITS && digits.length <= CARD_MAX_DIGITS && luhnOk(digits);

/**
 * 글 속 카드 번호의 자리(시작, 끝). 숫자 덩어리 경계에서만 자른다.
 * 덩어리 하나가 통째로 20자리를 넘으면 그 안을 잘라 보지 않는다(아무 숫자나 걸리기 때문).
 */
function cardSpans(text: string): [number, number][] {
  const spans: [number, number][] = [];
  for (const run of text.matchAll(DIGIT_RUN)) {
    const start = run.index ?? 0;
    const groups = [...run[0].matchAll(/\d+/g)].map((g) => ({ at: start + (g.index ?? 0), digits: g[0] }));
    let i = 0;
    while (i < groups.length) {
      let found = -1;
      let digits = '';
      // i에서 시작하는 가장 긴 카드 번호를 찾는다
      for (let j = i; j < groups.length; j++) {
        digits += groups[j]!.digits;
        if (digits.length > CARD_MAX_DIGITS) break;
        if (isCard(digits)) found = j;
      }
      if (found >= 0) {
        const last = groups[found]!;
        spans.push([groups[i]!.at, last.at + last.digits.length]);
        i = found + 1;
      } else {
        i += 1;
      }
    }
  }
  return spans;
}

/** 글에 카드 번호 모양(13~19자리, 사이 공백·- 허용, Luhn 맞음)이 있는가 */
export function looksLikeCardNumber(text: string): boolean {
  return cardSpans(text).length > 0;
}

/** 글 속 카드 번호와 인증번호 낱말 뒤의 숫자를 [가림]으로 바꾼다 */
export function maskSecretText(text: string): string {
  let out = '';
  let from = 0;
  for (const [s, e] of cardSpans(text)) {
    out += text.slice(from, s) + MASK;
    from = e;
  }
  out += text.slice(from);
  return out.replace(OTP_PATTERN, (_all, word: string, gap: string) => `${word}${gap}${MASK}`);
}
