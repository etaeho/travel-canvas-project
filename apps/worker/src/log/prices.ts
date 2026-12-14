// Claude 모델별 단가. 백만 토큰당 달러.
//
// 출처: Claude Code에 들어 있는 claude-api 참고 자료의 모델 표(2026-11-03 기준으로 적힌 값).
// 2026-12-14에 이 자료에서 옮겼다.
// 공식 단가 페이지(https://platform.claude.com/docs/en/about-claude/pricing.md)는 직접 열어 보지 않았다.
// 확인 필요: 실제 키를 받은 뒤(WT24) 공식 페이지와 맞는지 다시 본다.
//
// 값을 모르는 칸은 null로 둔다. 그 칸에 토큰이 있으면 비용도 null이 된다.

export interface ModelPrice {
  /** 입력 토큰 */
  inputPerMTok: number | null;
  /** 출력 토큰 */
  outputPerMTok: number | null;
  /** 캐시에서 읽은 입력 토큰 */
  cacheReadPerMTok: number | null;
  /** 캐시에 쓴 입력 토큰(5분 보관 기준, 입력 단가의 1.25배) */
  cacheWritePerMTok: number | null;
}

export const PRICES: Readonly<Record<string, ModelPrice>> = {
  // 기본 모델
  'claude-opus-5-5': { inputPerMTok: 4, outputPerMTok: 20, cacheReadPerMTok: 0.2, cacheWritePerMTok: 5 },
  // 대체 모델로 넘어갈 수 있는 모델. 캐시 단가는 자료에 없어서 비워 둔다
  'claude-opus-5': { inputPerMTok: 5, outputPerMTok: 25, cacheReadPerMTok: null, cacheWritePerMTok: null },
  'claude-opus-4-8': { inputPerMTok: 5, outputPerMTok: 25, cacheReadPerMTok: null, cacheWritePerMTok: null },
};
