// 웹 에이전트(apps/worker)와 웹 제어 MCP(apps/browser-mcp)가 함께 쓰는 안전 코드.
// 니디드 코드(core, lookup 패키지)에 기대지 않는다(05의 7절 Y7).
export { checkUrl, classifyUrl, checkResolvedHost, isFinalStepPath, isFinalStepPostPath, isPrivateAddress } from './url-guard';
export type { Resolve, UrlBlockReason, UrlCheck, UrlClass } from './url-guard';
export * from './url-lists';
export type { BlockReason, NavigationGuard, NavigationInfo, RouteResponse, RouteTable } from './types';
export { BLOCK_NOTICE_PHRASES, CAPTCHA_PHRASES, detectBlock, detectCaptcha } from './block-detect';
export type { BlockInput, BlockResult } from './block-detect';
export {
  DEFAULT_BLOCK_COOLDOWN_MS,
  DEFAULT_DAILY_PER_HOST,
  DEFAULT_MIN_INTERVAL_MS,
  TWO_LABEL_PUBLIC_SUFFIXES,
  createRateLimiter,
  siteOf,
} from './rate-limit';
export type { AcquireResult, RateLimiter, RateLimiterOptions, SiteCount } from './rate-limit';
export { MAX_REDIRECTS, fetchFollowingRedirects } from './live-fetch';
export type { FetchedResponse, LiveFetchDeps, LiveFetchOutcome } from './live-fetch';
export { findRoute, resolveRoute } from './routes';
export type { RouteOutcome } from './routes';
export type { ElementInfo, FormInfo, InputInfo } from './elements';
export { classifyField, isSearchField } from './fields';
export type { FieldKind } from './fields';
export { findWord } from './words';
export { INSPECT_JS, VISIBLE_TEXT_JS } from './page-scripts';
export { isCardField, splitCardInputs } from './fields';
export { MASK, looksLikeCardNumber, maskSecretText } from './secrets';
export { FINAL_STEP_WORDS, checkFinalStep, isFinalStepRequest, isIconOnly } from './final-step';
export type { FinalStepCheck } from './final-step';
export { MIN_TOKEN_CHARS, containsToken, distinctiveTokens } from './taint';
