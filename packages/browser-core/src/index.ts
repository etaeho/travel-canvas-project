// 웹 에이전트(apps/worker)와 웹 제어 MCP(apps/browser-mcp)가 함께 쓰는 안전 코드.
// 니디드 코드(core, lookup 패키지)에 기대지 않는다(05의 7절 Y7).
export { checkUrl, classifyUrl, checkResolvedHost, isFinalStepPath, isPrivateAddress } from './url-guard';
export type { Resolve, UrlBlockReason, UrlCheck, UrlClass } from './url-guard';
export * from './url-lists';
