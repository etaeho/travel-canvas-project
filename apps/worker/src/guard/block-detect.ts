// 차단 감지는 @needed/browser-core로 옮겼다(웹 제어 MCP 04의 3-2절).
// 워커는 다시 내보내기만 한다. 동작은 옮기기 전과 같다.
export { BLOCK_NOTICE_PHRASES, CAPTCHA_PHRASES, detectBlock } from '@needed/browser-core';
export type { BlockInput, BlockResult } from '@needed/browser-core';
