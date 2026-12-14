// 가짜 Claude 시험. 대본대로 응답한다.
import { describe, expect, it } from 'vitest';
import { createFakeClient } from '../../src/claude/fake';
import type { TurnInput } from '../../src/claude/client';

const input = (text: string): TurnInput => ({ system: 's', messages: [{ role: 'user', content: text }], tools: [] });
const signal = () => new AbortController().signal;

describe('가짜 Claude', () => {
  it('③ 대본대로 차례로 응답하고 usage를 준다', async () => {
    const client = createFakeClient([
      {
        content: [{ type: 'tool_use', id: 'toolu_1', name: 'navigate', input: { url: 'https://a.example.test/' }, toolset_name: 'browser' }],
        stop_reason: 'tool_use',
        usage: { input_tokens: 100, output_tokens: 20 },
      },
      { content: [{ type: 'text', text: '끝' }], stop_reason: 'end_turn', usage: { input_tokens: 150, output_tokens: 5 } },
    ]);
    const first = await client.turn(input('하나'), signal());
    expect(first.stopReason).toBe('tool_use');
    expect(first.usage).toEqual({ input_tokens: 100, output_tokens: 20 });
    expect(first.model).toBe('claude-opus-5-5');
    expect(first.fellBack).toBe(false);
    expect(first.content[0]).toMatchObject({ type: 'tool_use', name: 'navigate' });

    const second = await client.turn(input('둘'), signal());
    expect(second.stopReason).toBe('end_turn');
    expect(second.usage.output_tokens).toBe(5);

    // 받은 입력을 모아 둔다
    expect(client.calls.map((c) => c.messages[0]?.content)).toEqual(['하나', '둘']);
    expect(client.remaining()).toBe(0);
  });

  it('대본이 끝났는데 또 부르면 오류', async () => {
    const client = createFakeClient([{ content: [], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } }]);
    await client.turn(input('a'), signal());
    await expect(client.turn(input('b'), signal())).rejects.toThrow('대본');
  });

  it('끊긴 signal이면 응답하지 않는다', async () => {
    const client = createFakeClient([{ content: [], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } }]);
    const c = new AbortController();
    c.abort();
    await expect(client.turn(input('a'), c.signal)).rejects.toThrow();
    expect(client.remaining()).toBe(1);
  });

  it('거절과 대체 모델 응답을 흉내 낸다', async () => {
    const client = createFakeClient([
      { content: [], stop_reason: 'refusal', usage: { input_tokens: 10, output_tokens: 0 } },
      {
        content: [
          { type: 'fallback', from: { model: 'claude-opus-5-5' }, to: { model: 'claude-opus-4-8' } },
          { type: 'text', text: '대체 모델 답' },
        ],
        stop_reason: 'end_turn',
        usage: { input_tokens: 10, output_tokens: 3, iterations: [{ type: 'fallback_message' }] },
        model: 'claude-opus-4-8',
      },
    ]);
    const refused = await client.turn(input('a'), signal());
    expect(refused.stopReason).toBe('refusal');
    const fell = await client.turn(input('b'), signal());
    expect(fell.model).toBe('claude-opus-4-8');
    expect(fell.fellBack).toBe(true);
  });

  it('대본을 바깥에서 고쳐도 응답이 바뀌지 않는다', async () => {
    const script = [{ content: [{ type: 'text', text: '원래' }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } }];
    const client = createFakeClient(script);
    (script[0]!.content[0] as { text: string }).text = '바뀜';
    const out = await client.turn(input('a'), signal());
    expect(out.content[0]).toEqual({ type: 'text', text: '원래' });
  });
});
