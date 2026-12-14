// Claude 요청 설정(04의 5절).
//
// 확인한 것(2026-12-14). 읽은 곳: Claude Code에 딸린 claude-api 안내서(typescript/claude-api/README.md,
// streaming.md, shared/model-migration.md의 refusal 절)와 설치한 @anthropic-ai/sdk 1.20.0의 타입 파일.
// 원문 주소: https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback ,
//            https://platform.claude.com/docs/en/agents-and-tools/tool-use/browser-use-sdk.md
// (원문 페이지는 직접 열지 않았다. 실제 사이트에 가지 않는다는 규칙 때문이다.)
//
// - 스트리밍: client.messages.stream(본문, 요청 설정)으로 부르고 stream.finalMessage()로 다 모은 응답을 받는다.
//   요청 설정의 signal로 끊는다.
// - 베타 머리글: 'server-side-fallback-2026-07-01'. 'fallbacks: "default"'(글 하나 꼴)는 이 머리글이 있어야 한다.
//   SDK에서는 client.beta.messages.*의 betas 칸이나 'anthropic-beta' 머리글로 넣는다.
//   우리는 messages.stream만 쓰고 요청 설정의 headers에 'anthropic-beta'로 넣는다.
//   fallbacks는 요청 본문의 맨 위 칸이다. SDK의 베타 타입(BetaFallbacksParam = 배열 | 'default')에만 있다.
// - 대체 모델로 넘어간 응답: content에 { type: 'fallback', from: { model }, to: { model } } 블록이 넘어간 자리에 생긴다.
//   누가 답했는지는 usage.iterations에 type 'fallback_message' 줄이 있는지로 본다(블록이 없는 경우가 있다).
//   맨 위 model은 실제로 답한 모델이다. 대체 모델도 거절하면 stop_reason이 'refusal'이다.
//   거절은 HTTP 200에 stop_reason 'refusal'. stop_details는 참고만 한다.
// - 생각하기: claude-opus-5-5는 끌 수 없다. { type: 'adaptive' }. 노력 수준은 output_config.effort, 이 모델의 기본은 'medium'.
// - SDK의 브라우저 도구 도우미: @anthropic-ai/sdk/helpers/beta/toolsets/browser의
//   BetaAbstractBrowserToolset20260801(베타). 도구 실행기(toolRunner)가 부른다.
//   URL 정책(BetaURLPolicy) 같은 끼울 자리가 있으나 우리 검사(주소, 속도, 차단, 누르기, 입력)를 모두 담지 못하고,
//   이름과 쓰는 법을 문서로 확인하지 못했다. 쓰지 않는다. 동작은 우리 실행기(browser/executor.ts)가 한다.
//
// 확인 필요
// - 'fallbacks: "default"'가 claude-opus-5-5에서 어느 모델로 넘기는지(거절 종류에 따라 서버가 고른다).
// - 서버 쪽 대체 모델 응답이 스트리밍에서 우리 finalMessage()에 위 모양대로 모이는지(WT24).
import { BROWSER_TOOL_TYPE } from '../browser/actions';
import type { MessageParam, ToolDefinition, TurnInput } from './client';

export const MODEL = 'claude-opus-5-5';
export const MAX_TOKENS = 16000;
export const EFFORT = 'medium';
export const BETA_HEADERS: readonly string[] = ['server-side-fallback-2026-07-01'];

/** 브라우저 도구 정의. 꺼 둔 구성원을 켜는 configs는 넣지 않는다 */
export const BROWSER_TOOL = { type: BROWSER_TOOL_TYPE } as const;

export interface ClaudeRequest {
  model: string;
  max_tokens: number;
  thinking: { type: 'adaptive' };
  output_config: { effort: 'medium' };
  system: string;
  messages: MessageParam[];
  tools: (typeof BROWSER_TOOL | ToolDefinition)[];
  fallbacks: 'default';
}

export function buildRequest(input: TurnInput): ClaudeRequest {
  return {
    model: MODEL,
    max_tokens: MAX_TOKENS,
    thinking: { type: 'adaptive' },
    output_config: { effort: EFFORT },
    system: input.system,
    messages: input.messages,
    tools: [BROWSER_TOOL, ...input.tools],
    fallbacks: 'default',
  };
}
