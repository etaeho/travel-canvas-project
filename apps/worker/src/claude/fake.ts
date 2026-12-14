// 가짜 Claude. 정해 둔 대본(차례별 내용 블록, stop_reason, usage)을 차례로 내놓는다.
// 키 없이 탐색 루프 전체를 시험한다. 받은 입력은 calls에 모은다.
import { MODEL } from './config';
import { didFallBack, type ClaudeClient, type ContentBlock, type TurnInput, type TurnOutput, type Usage } from './client';

export interface FakeTurn {
  content: ContentBlock[];
  stop_reason: string | null;
  usage: Usage;
  /** 없으면 claude-opus-5-5 */
  model?: string;
}

export interface FakeClaudeClient extends ClaudeClient {
  /** 지금까지 받은 입력. 부를 때마다 복사해 둔다 */
  readonly calls: readonly TurnInput[];
  /** 남은 대본 수 */
  remaining(): number;
}

export function createFakeClient(script: readonly FakeTurn[]): FakeClaudeClient {
  const turns = structuredClone([...script]);
  const calls: TurnInput[] = [];
  let next = 0;

  return {
    calls,
    remaining: () => turns.length - next,

    async turn(input, signal) {
      signal.throwIfAborted();
      const step = turns[next];
      if (!step) throw new Error(`가짜 Claude의 대본이 끝났습니다(${turns.length}차례)`);
      next += 1;
      calls.push(structuredClone(input));
      const out: TurnOutput = {
        content: structuredClone(step.content),
        stopReason: step.stop_reason,
        usage: structuredClone(step.usage),
        model: step.model ?? MODEL,
        fellBack: didFallBack(step.content, step.usage),
      };
      return out;
    },
  };
}
