// 진짜 Claude 구현. @anthropic-ai/sdk의 messages.stream만 쓴다(config.ts 맨 위 주석).
// 시험에서는 만들기만 하고 부르지 않는다. 키는 ANTHROPIC_API_KEY로만 받고 어디에도 적지 않는다.
import Anthropic from '@anthropic-ai/sdk';
import { BETA_HEADERS, buildRequest } from './config';
import { didFallBack, type ClaudeClient, type ContentBlock, type TurnOutput, type Usage } from './client';

export interface AnthropicClientOptions {
  /** 없으면 환경 변수 ANTHROPIC_API_KEY */
  apiKey?: string;
}

export function createAnthropicClient(options: AnthropicClientOptions = {}): ClaudeClient {
  const apiKey = (options.apiKey ?? process.env.ANTHROPIC_API_KEY ?? '').trim();
  if (apiKey === '') throw new Error('ANTHROPIC_API_KEY가 없어 진짜 Claude를 쓸 수 없습니다');
  const sdk = new Anthropic({ apiKey });

  return {
    async turn(input, signal) {
      const body = buildRequest(input);
      // fallbacks와 우리 도구 모양은 SDK의 일반 타입에 없어 넓혀 넘긴다. 본문은 그대로 보내진다
      const stream = sdk.messages.stream(body as unknown as Parameters<typeof sdk.messages.stream>[0], {
        headers: { 'anthropic-beta': BETA_HEADERS.join(',') },
        signal,
      });
      const message = await stream.finalMessage();
      return toTurnOutput(message as unknown as RawMessage);
    },
  };
}

/** 응답에서 우리가 읽는 칸 */
export interface RawMessage {
  model: string;
  content: ContentBlock[];
  stop_reason: string | null;
  usage: Usage;
}

export function toTurnOutput(message: RawMessage): TurnOutput {
  return {
    content: message.content,
    stopReason: message.stop_reason,
    usage: message.usage,
    model: message.model,
    fellBack: didFallBack(message.content, message.usage),
  };
}
