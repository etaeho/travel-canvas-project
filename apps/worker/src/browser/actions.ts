// Claude 브라우저 도구(browser_toolset_20260801)의 호출 모양.
//
// 읽은 곳(2026-12-14)
// 1. Claude Code에 딸린 claude-api 안내서 shared/tool-use-concepts.md "Client-Side Tools: Browser Use"
//    (원문 주소: https://platform.claude.com/docs/en/agents-and-tools/tool-use/browser-use-tool.md.
//     원문 페이지는 직접 열지 않았다. 실제 사이트에 가지 않는다는 규칙 때문이다.)
// 2. 설치한 @anthropic-ai/sdk 1.20.0의 타입 파일
//    resources/messages/messages.d.ts(BrowserNavigateInput, BrowserLeftClickInput 등),
//    lib/internal/toolsets/registry.d.ts(구성원별 기본 켜짐)
//
// 확인한 것
// - 도구 정의는 { type: 'browser_toolset_20260801' } 하나. name이 없고 베타 머리글도 없다.
//   구성원을 끄고 켜는 것은 configs: { <구성원>: { enabled } }로 한다.
// - 호출 하나는 tool_use 블록이다. name이 구성원 이름이고, toolset_name이 'browser'이고,
//   input에는 그 구성원의 입력만 있다. 한 차례에 여러 번 부르기도 한다.
// - 결과는 다음 user 메시지에 호출마다 tool_result 하나씩, 차례대로 넣는다.
//   모든 결과에 toolset_name: 'browser'를 다시 적는다. 하나라도 빠뜨리면 다음 요청이 거부된다.
// - 호출 하나가 실패하면 그 결과에 is_error: true와 설명을 넣고 거기서 멈춘다.
//   그 차례의 나머지 호출에는 is_error: true와 정확히
//   'Not executed: an earlier action in this turn failed.'를 넣는다.
// - 구성원 31개. 기본으로 꺼진 것은 javascript_exec, file_upload, read_console, read_network 넷이다.
//   나머지는 기본으로 켜져 있다. 그래서 우리가 실행하지 않는 구성원(scroll, find 등)도 불릴 수 있다.
//   그런 호출은 거부 결과로 돌려준다.
// - 입력 모양(우리가 실행하는 것만)
//   navigate { url, tab_id? }  url은 주소 또는 'back' / 'forward' / 'reload'
//   read_page { depth?, filter?, ref?, tab_id? }
//   get_page_text { tab_id? }
//   left_click { target, modifiers?, tab_id? }
//     target은 { type: 'coordinate', x, y }(창 기준 픽셀) 또는 { type: 'ref', ref }('ref_7' 같은 번호)
//   type { text, tab_id? }
//   key { text, repeat?, tab_id? }  text는 키 이름이나 조합
//   screenshot { tab_id? }
//
// 확인 필요
// - 요소 번호는 read_page·find 결과에 적힌 것을 Claude가 다시 쓴다. 우리 read_page 결과의 글 모양
//   (번호를 어떻게 적어 주면 Claude가 잘 쓰는지)은 WT24에서 진짜 Claude로 본다.
// - 'back' / 'forward' / 'reload'는 지금 실행하지 않는다(주소 검사에서 거부된다).
// - tab_id는 보지 않는다. 문맥 하나에 탭 하나만 쓴다.

export const BROWSER_TOOL_TYPE = 'browser_toolset_20260801';
export const BROWSER_TOOLSET_NAME = 'browser';
export const NOT_EXECUTED_TEXT = 'Not executed: an earlier action in this turn failed.';

/** 꺼 두는 구성원. 켜는 설정을 넣지 않는다. 요청이 와도 거부한다 */
export const DISABLED_MEMBERS: readonly string[] = ['javascript_exec', 'file_upload', 'read_console', 'read_network'];

/** 우리 실행기가 실행하는 구성원 */
export const SUPPORTED_MEMBERS = ['navigate', 'read_page', 'get_page_text', 'left_click', 'type', 'key', 'screenshot'] as const;
export type SupportedMember = (typeof SUPPORTED_MEMBERS)[number];

/** Claude 응답의 tool_use 블록 중 브라우저 도구 호출 */
export interface BrowserToolUse {
  id: string;
  /** 구성원 이름 */
  name: string;
  input: unknown;
  toolset_name?: string;
}

export type ClickTarget = { type: 'coordinate'; x: number; y: number } | { type: 'ref'; ref: string };

export type ParsedAction =
  | { member: 'navigate'; url: string }
  | { member: 'read_page' }
  | { member: 'get_page_text' }
  | { member: 'left_click'; target: ClickTarget }
  | { member: 'type'; text: string }
  | { member: 'key'; text: string }
  | { member: 'screenshot' };

/** disabled-member: 꺼 둔 구성원. unsupported-member: 우리가 실행하지 않는 구성원 */
export type ParseFailure = 'disabled-member' | 'unsupported-member' | 'bad-input';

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
    case 'get_page_text':
      return { ok: true, action: { member: 'get_page_text' } };
    case 'screenshot':
      return { ok: true, action: { member: 'screenshot' } };
    case 'type':
      return typeof input.text === 'string' ? { ok: true, action: { member: 'type', text: input.text } } : bad();
    case 'key':
      return typeof input.text === 'string' && input.text !== ''
        ? { ok: true, action: { member: 'key', text: input.text } }
        : bad();
    case 'left_click': {
      // 누른 채 다른 키를 함께 누르는 것(modifiers)은 하지 않는다. 새 탭으로 열리는 일 등을 막는다
      if (input.modifiers !== undefined && input.modifiers !== null && input.modifiers !== '') return bad();
      const t = isRecord(input.target) ? input.target : null;
      if (t?.type === 'coordinate' && isFiniteNumber(t.x) && isFiniteNumber(t.y)) {
        return { ok: true, action: { member: 'left_click', target: { type: 'coordinate', x: t.x, y: t.y } } };
      }
      if (t?.type === 'ref' && typeof t.ref === 'string' && t.ref !== '') {
        return { ok: true, action: { member: 'left_click', target: { type: 'ref', ref: t.ref } } };
      }
      return bad();
    }
    default:
      return { ok: false, reason: 'unsupported-member' };
  }
}

function bad(): ParseResult {
  return { ok: false, reason: 'bad-input' };
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
