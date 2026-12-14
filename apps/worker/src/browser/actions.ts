// Claude 브라우저 도구(browser_toolset_20260801)의 호출 모양.
//
// 읽은 곳(2026-12-14): Claude Code에 딸린 claude-api 안내서
//   shared/tool-use-concepts.md "Client-Side Tools: Browser Use"
//   원문 주소: https://platform.claude.com/docs/en/agents-and-tools/tool-use/browser-use-tool.md
//   (원문 페이지는 이 단위에서 직접 열지 않았다. 실제 사이트에 가지 않는다는 규칙 때문이다.)
//
// 확인한 것
// - 도구 정의는 { type: 'browser_toolset_20260801' } 하나. name이 없고 베타 머리글도 없다.
// - Claude는 구성원 도구(navigate, read_page, left_click, type, screenshot 등)를 부른다.
//   한 차례에 여러 번 부르기도 한다.
// - 호출 하나는 tool_use 블록이다. name이 구성원 이름이고, toolset_name이 'browser'이고,
//   input에는 그 구성원의 입력만 있다.
// - 결과는 다음 user 메시지에 호출마다 tool_result 하나씩, 차례대로 넣는다.
//   모든 결과에 toolset_name: 'browser'를 다시 적는다. 하나라도 빠뜨리면 다음 요청이 거부된다.
// - 호출 하나가 실패하면 그 결과에 is_error: true와 설명을 넣고 거기서 멈춘다.
//   그 차례의 나머지 호출에는 is_error: true와 정확히
//   'Not executed: an earlier action in this turn failed.'를 넣는다.
// - javascript_exec, file_upload, read_console, read_network는 기본으로 꺼져 있다.
//
// 확인 필요(원문의 구성원 표를 읽지 못했다. WT24 전에 원문으로 맞춘다)
// - 구성원의 전체 목록과 각 입력 칸 이름. 아래 칸 이름은 가정이다.
//   navigate { url }, left_click { coordinate: [x, y] } 또는 { ref }, type { text }.
// - 누르기 대상을 좌표로 주는지, 요소 번호로 주는지. 둘 다 받는다.
//   요소 번호는 우리 read_page 결과에 적어 준 번호('e3' 등)로 본다.
// - 모르는 모양의 입력은 실행하지 않고 거부한다. 지어내서 실행하지 않는다.

export const BROWSER_TOOL_TYPE = 'browser_toolset_20260801';
export const BROWSER_TOOLSET_NAME = 'browser';
export const NOT_EXECUTED_TEXT = 'Not executed: an earlier action in this turn failed.';

/** 꺼 두는 구성원. 켜는 설정을 넣지 않는다. 요청이 와도 거부한다 */
export const DISABLED_MEMBERS: readonly string[] = ['javascript_exec', 'file_upload', 'read_console', 'read_network'];

/** 우리 실행기가 실행하는 구성원 */
export const SUPPORTED_MEMBERS = ['navigate', 'read_page', 'left_click', 'type', 'screenshot'] as const;
export type SupportedMember = (typeof SUPPORTED_MEMBERS)[number];

/** Claude 응답의 tool_use 블록 중 브라우저 도구 호출 */
export interface BrowserToolUse {
  id: string;
  /** 구성원 이름 */
  name: string;
  input: unknown;
  toolset_name?: string;
}

export type ClickTarget = { coordinate: [number, number] } | { ref: string };

export type ParsedAction =
  | { member: 'navigate'; url: string }
  | { member: 'read_page' }
  | { member: 'left_click'; target: ClickTarget }
  | { member: 'type'; text: string }
  | { member: 'screenshot' };

export type ParseFailure = 'disabled-member' | 'unknown-member' | 'bad-input';

export type ParseResult = { ok: true; action: ParsedAction } | { ok: false; reason: ParseFailure };

export function parseBrowserAction(use: BrowserToolUse): ParseResult {
  if (DISABLED_MEMBERS.includes(use.name)) return { ok: false, reason: 'disabled-member' };
  const input = isRecord(use.input) ? use.input : {};
  switch (use.name) {
    case 'navigate':
      return typeof input.url === 'string' && input.url !== ''
        ? { ok: true, action: { member: 'navigate', url: input.url } }
        : bad();
    case 'read_page':
      return { ok: true, action: { member: 'read_page' } };
    case 'screenshot':
      return { ok: true, action: { member: 'screenshot' } };
    case 'type':
      return typeof input.text === 'string' ? { ok: true, action: { member: 'type', text: input.text } } : bad();
    case 'left_click': {
      const c = input.coordinate;
      if (Array.isArray(c) && c.length === 2 && c.every((n) => typeof n === 'number' && Number.isFinite(n))) {
        return { ok: true, action: { member: 'left_click', target: { coordinate: [c[0] as number, c[1] as number] } } };
      }
      if (typeof input.ref === 'string' && input.ref !== '') {
        return { ok: true, action: { member: 'left_click', target: { ref: input.ref } } };
      }
      return bad();
    }
    default:
      return { ok: false, reason: 'unknown-member' };
  }
}

function bad(): ParseResult {
  return { ok: false, reason: 'bad-input' };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
