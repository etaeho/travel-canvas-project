// 브라우저 정보(04의 6절). 자기를 밝힌다. 사람인 척 꾸미지 않는다.
// 안내 페이지 주소는 사람이 정한다(05의 9절). 정해지기 전에는 넣지 않는다.

export const NEEDED_BOT_TOKEN = 'NeededBot/0.1';

/** 브라우저의 기본 User-Agent 끝에 니디드 표시를 붙인다 */
export function withNeededBot(baseUserAgent: string, suffix: string = NEEDED_BOT_TOKEN): string {
  const base = baseUserAgent.trim();
  return base === '' ? suffix : `${base} ${suffix}`;
}
