// 막는 주소 목록은 @needed/browser-core로 옮기며 뜻별로 나눴다(웹 제어 MCP 04의 3-3절).
// 워커는 나눈 것을 합친 이름을 다시 내보내기만 한다. 워커는 모두 막는다.
export {
  ALLOWED_SCHEMES,
  BLOCKED_HOSTS,
  BLOCKED_HOST_FIRST_LABELS,
  BLOCKED_PATH_SUBSTRINGS,
  BLOCKED_PATH_TOKEN_PREFIXES,
  INTERNAL_HOST_SUFFIXES,
} from '@needed/browser-core';
