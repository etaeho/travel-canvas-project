// 웹 에이전트 작업 패키지. 탐색 루프는 다음 단위에서 더한다.
export { checkUrl, checkResolvedHost, isPrivateAddress } from './guard/url-guard';
export type { Resolve, UrlBlockReason, UrlCheck } from './guard/url-guard';
export { detectBlock, CAPTCHA_PHRASES, BLOCK_NOTICE_PHRASES } from './guard/block-detect';
export type { BlockInput, BlockResult } from './guard/block-detect';
export {
  createRateLimiter,
  siteOf,
  DEFAULT_MIN_INTERVAL_MS,
  DEFAULT_DAILY_PER_HOST,
  DEFAULT_BLOCK_COOLDOWN_MS,
} from './guard/rate-limit';
export type { AcquireResult, RateLimiter, RateLimiterOptions, SiteCount } from './guard/rate-limit';
export { createPlaywrightRunner } from './browser/playwright-runner';
export type { PlaywrightRunner, PlaywrightRunnerOptions, PlaywrightContextHandle } from './browser/playwright-runner';
export { createFakeRunner } from './browser/fake-runner';
export type { FakeRunner, FakeRunnerOptions } from './browser/fake-runner';
export { NEEDED_BOT_TOKEN, withNeededBot } from './browser/user-agent';
export { ContextClosedError } from './browser/runner';
export type {
  BrowserAction,
  BrowserContextHandle,
  BrowserRunner,
  NavigationGuard,
  RawActionResult,
  RequestEvent,
  RouteResponse,
  RouteTable,
} from './browser/runner';
