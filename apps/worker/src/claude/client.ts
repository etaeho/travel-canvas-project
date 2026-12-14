// Claude를 부르는 경계(04의 5-1절). 탐색 루프는 Claude를 직접 부르지 않고 이것만 쓴다.
// 진짜 구현(anthropic.ts)과 가짜 구현(fake.ts)이 같은 모양을 따른다.
// SDK 타입에 기대지 않게 우리 모양으로 둔다. 가짜 구현은 SDK 없이도 돈다.

/** 응답의 내용 블록. 루프가 쓰는 것만 이름을 붙이고 나머지는 그대로 넘긴다 */
export type ContentBlock =
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: unknown; toolset_name?: string }
  /** 대체 모델로 넘어간 자리. from·to에 모델 이름이 있다 */
  | { type: 'fallback'; from: { model: string }; to: { model: string } }
  | { type: string; [key: string]: unknown };

/** 요청에 넣는 메시지. tool_result 등도 그대로 담는다 */
export interface MessageParam {
  role: 'user' | 'assistant';
  content: string | Record<string, unknown>[];
}

/** 우리가 정의하는 도구(report_findings 등) */
export interface ToolDefinition {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

export interface Usage {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  /** 시도마다 한 줄. 대체 모델이 답했으면 type이 'fallback_message'인 줄이 있다 */
  iterations?: { type: string; [key: string]: unknown }[] | null;
}

export interface TurnInput {
  system: string;
  messages: MessageParam[];
  /** 브라우저 도구 말고 더 넘길 도구 */
  tools: ToolDefinition[];
}

export interface TurnOutput {
  content: ContentBlock[];
  /** 'end_turn' | 'tool_use' | 'max_tokens' | 'refusal' | 'pause_turn' 등. 거절은 'refusal' */
  stopReason: string | null;
  usage: Usage;
  /** 실제로 답한 모델 이름 */
  model: string;
  /** 서버 쪽 대체 모델이 답했는가 */
  fellBack: boolean;
}

export interface ClaudeClient {
  /** 대화 한 차례. 스트리밍으로 받아 다 모은 응답을 돌려준다 */
  turn(input: TurnInput, signal: AbortSignal): Promise<TurnOutput>;
}

/** 대체 모델이 답했는지: usage.iterations의 fallback_message, 또는 fallback 블록 */
export function didFallBack(content: readonly ContentBlock[], usage: Usage): boolean {
  if ((usage.iterations ?? []).some((it) => it.type === 'fallback_message')) return true;
  return content.some((b) => b.type === 'fallback');
}
