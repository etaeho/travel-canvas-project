// 넘기기마다 검사하며 따라가기는 @needed/browser-core로 옮겼다(웹 제어 MCP 04의 3-2절).
// 워커는 다시 내보내기만 한다.
export { MAX_REDIRECTS, fetchFollowingRedirects } from '@needed/browser-core';
export type { FetchedResponse, LiveFetchDeps, LiveFetchOutcome } from '@needed/browser-core';
