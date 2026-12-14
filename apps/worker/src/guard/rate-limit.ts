// 속도 제한과 막힌 호스트는 @needed/browser-core로 옮겼다(웹 제어 MCP 04의 3-2절).
// 워커는 다시 내보내기만 한다. 기본값(3초, 200쪽, 1시간)도 그대로다.
export {
  DEFAULT_BLOCK_COOLDOWN_MS,
  DEFAULT_DAILY_PER_HOST,
  DEFAULT_MIN_INTERVAL_MS,
  TWO_LABEL_PUBLIC_SUFFIXES,
  createRateLimiter,
  siteOf,
} from '@needed/browser-core';
export type { AcquireResult, RateLimiter, RateLimiterOptions, SiteCount } from '@needed/browser-core';
