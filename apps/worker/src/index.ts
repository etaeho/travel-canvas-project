// 웹 에이전트 작업 패키지.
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
export { createExecutor } from './browser/executor';
export type { ExecOutcome, ExecResult, Executor, ExecutorOptions } from './browser/executor';
export {
  BROWSER_TOOL_TYPE,
  BROWSER_TOOLSET_NAME,
  DISABLED_MEMBERS,
  NOT_EXECUTED_TEXT,
  SUPPORTED_MEMBERS,
  parseBrowserAction,
} from './browser/actions';
export type { BrowserToolUse, ParsedAction } from './browser/actions';
export { BLOCKED_CLICK_WORDS, checkClickTarget } from './browser/click-guard';
export { isSearchInput, isSecretInput } from './browser/input-guard';
export { notExecutedToolResult, toToolResult } from './browser/tool-result';
export type { BrowserToolResult, ToolResultContent } from './browser/tool-result';
export type { ElementInfo, FormInfo, InputInfo } from './browser/runner';
export { createAnthropicClient, toTurnOutput } from './claude/anthropic';
export { createFakeClient } from './claude/fake';
export type { FakeClaudeClient, FakeTurn } from './claude/fake';
export { BETA_HEADERS, BROWSER_TOOL, EFFORT, MAX_TOKENS, MODEL, buildRequest } from './claude/config';
export type { ClaudeRequest } from './claude/config';
export { didFallBack } from './claude/client';
export type { ClaudeClient, ContentBlock, MessageParam, ToolDefinition, TurnInput, TurnOutput, Usage } from './claude/client';
export { systemPrompt } from './agent/system-prompt';
export { userMessage } from './agent/user-message';
export { FIELD_NAMES, QUOTE_MAX, REPORT_TOOL_NAME, buildFields, parseReport, reportToolDefinition } from './agent/report-tool';
export type { BuiltFields, ParseReportResult } from './agent/report-tool';
export { isBlogHost, siteLabel } from './agent/site-labels';
export { PRICES } from './log/prices';
export type { ModelPrice } from './log/prices';
export { costUsd, createRunLog, defaultLogDir, writeRunLog } from './log/run-log';
export type { RunLogBuilder, RunLogOptions, UsageEntry } from './log/run-log';
export { createTrailRecorder } from './trail/recorder';
export type { TrailRecorder, TrailRecorderOptions } from './trail/recorder';
export { stepLabel } from './trail/step-label';
export { REPORT_NUDGE, runAgentLoop } from './agent/loop';
export type { AgentLoopOptions, AgentLoopResult } from './agent/loop';
export { blockedLabel, openingLabel } from './agent/progress';
export { DEFAULT_MAX_ACTIONS, DEFAULT_TIME_LIMIT_MS, resolveTasks, runLookup } from './run-lookup';
export type { LookupContext, LookupOutcome, PreTask, PreTaskResult } from './run-lookup';
export { DEFAULT_MAX_AGENTS, createAgentPool, maxAgentsFromEnv } from './agent/pool';
export type { AgentPool, PoolJob, PoolOutcome } from './agent/pool';
export { runBatch, sharedRateLimiter, stateFor } from './run-batch';
export type { BatchContext, BatchInput, BatchOutcome } from './run-batch';
export { KAKAO_DIRECTIONS_URL, kakaoDriveTime, kakaoRouteTask } from './route/kakao';
export type { KakaoDriveOptions, KakaoFailure, KakaoResult, KakaoRouteOptions } from './route/kakao';
