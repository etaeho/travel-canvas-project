// 걸음의 이름표(03의 S14, 5절 "거부된 걸음"). 사람이 읽는 짧은 말.
// 입력 글자는 검색창에 친 검색어만 쓴다. 실행 결과의 말이나 페이지 글은 쓰지 않는다.
import type { BrowserToolUse } from '../browser/actions';
import type { ExecResult } from '../browser/executor';

/** 허용되어 실행된 동작의 말 */
const DONE_LABELS: Record<string, string> = {
  navigate: '페이지 열기',
  read_page: '페이지 읽기',
  get_page_text: '페이지 읽기',
  left_click: '누르기',
  key: '검색 보내기',
  screenshot: '화면 보기',
};

/** 거부 이유(앞부분이 같으면 같은 말) → 사람이 읽는 말. 더 긴 것을 먼저 본다 */
const REASONS: readonly [string, string][] = [
  ['url:blocked-host', '로그인 페이지'],
  ['url:blocked-path', '로그인·결제·예약 페이지'],
  ['url:private-address', '내부 주소'],
  ['url:scheme', '열 수 없는 주소'],
  ['url:bad-url', '열 수 없는 주소'],
  ['url:resolve-failed', '열 수 없는 주소'],
  ['url:navigation-blocked', '허용하지 않는 페이지로 넘어가려 함'],
  ['host:blocked', '막힌 사이트'],
  ['rate:daily-limit', '오늘 한도를 다 씀'],
  ['rate:blocked', '막힌 사이트'],
  ['rate:aborted', '멈춤'],
  ['member:', '쓰지 않는 동작'],
  ['click:no-target', '누를 대상이 없음'],
  ['click:submit-not-search', '검색이 아닌 폼 보내기'],
  ['input:key-not-allowed', '허용하지 않는 키'],
  ['input:form-not-search', '검색이 아닌 폼 보내기'],
  ['input:', '검색창이 아닌 칸'],
  ['block:captcha', '보안 문자'],
  ['block:login-wall', '로그인 요구'],
  ['block:http-status', '접속 거부'],
  ['block:rate-limit', '접속 거부'],
];

function reasonText(reason: string | null): string {
  if (reason === null) return '허용하지 않는 동작';
  // 누르지 않는 버튼은 걸린 낱말을 함께 보인다. 낱말은 페이지 글이 아니라 우리 목록의 말이다
  const word = /^click:blocked-word:(.+)$/.exec(reason);
  if (word) return `누르지 않는 버튼(${word[1]})`;
  const hit = REASONS.find(([prefix]) => reason.startsWith(prefix));
  return hit ? hit[1] : '허용하지 않는 동작';
}

export function stepLabel(action: BrowserToolUse, result: ExecResult): string {
  switch (result.outcome) {
    case 'denied':
      return `막음: ${reasonText(result.reason)}`;
    case 'blocked':
      return `막힘: ${reasonText(result.reason)}`;
    case 'error':
      return `실패: ${DONE_LABELS[action.name] ?? '동작'}`;
    case 'done':
      if (action.name === 'type') return result.typedQuery !== undefined ? `"${result.typedQuery}" 검색` : '검색창 입력';
      return DONE_LABELS[action.name] ?? action.name;
  }
}
