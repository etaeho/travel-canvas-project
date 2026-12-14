// 실행 결과를 Claude에게 돌려줄 tool_result로 바꾼다.
// 모든 결과에 toolset_name: 'browser'를 적는다(actions.ts 맨 위의 확인한 것).
import { BROWSER_TOOLSET_NAME, NOT_EXECUTED_TEXT } from './actions';
import type { ExecResult } from './executor';

export type ToolResultContent =
  | { type: 'text'; text: string }
  | { type: 'image'; source: { type: 'base64'; media_type: 'image/jpeg'; data: string } };

export interface BrowserToolResult {
  type: 'tool_result';
  tool_use_id: string;
  toolset_name: typeof BROWSER_TOOLSET_NAME;
  content: ToolResultContent[];
  is_error?: true;
}

/** 허용·거부·막힘·오류 모두 결과로 돌려준다. 거부·막힘·오류는 is_error를 붙인다 */
export function toToolResult(result: ExecResult): BrowserToolResult {
  const content: ToolResultContent[] = [{ type: 'text', text: result.message }];
  if (result.image) {
    content.push({
      type: 'image',
      source: { type: 'base64', media_type: 'image/jpeg', data: Buffer.from(result.image).toString('base64') },
    });
  }
  return {
    type: 'tool_result',
    tool_use_id: result.toolUseId,
    toolset_name: BROWSER_TOOLSET_NAME,
    content,
    ...(result.outcome === 'done' ? {} : { is_error: true as const }),
  };
}

/** 앞 동작이 실패해 실행하지 않은 호출의 결과 */
export function notExecutedToolResult(toolUseId: string): BrowserToolResult {
  return {
    type: 'tool_result',
    tool_use_id: toolUseId,
    toolset_name: BROWSER_TOOLSET_NAME,
    is_error: true,
    content: [{ type: 'text', text: NOT_EXECUTED_TEXT }],
  };
}
