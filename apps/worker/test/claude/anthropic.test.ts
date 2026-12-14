// 진짜 Claude 구현 시험. 만들기만 하고 부르지 않는다. 네트워크에 나가지 않는다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAnthropicClient, toTurnOutput } from '../../src/claude/anthropic';

describe('진짜 Claude 구현', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('④ 키가 없으면 만들 수 없다', () => {
    // 완료 확인은 env -u ANTHROPIC_API_KEY로 돈다. 루트 npm test에서도 같게 키를 비운다
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    expect(() => createAnthropicClient({})).toThrow('ANTHROPIC_API_KEY');
    expect(() => createAnthropicClient({ apiKey: '' })).toThrow('ANTHROPIC_API_KEY');
    expect(() => createAnthropicClient({ apiKey: '   ' })).toThrow('ANTHROPIC_API_KEY');
  });

  it('키가 있으면 만든다(부르지는 않는다)', () => {
    const client = createAnthropicClient({ apiKey: 'not-a-real-key' });
    expect(typeof client.turn).toBe('function');
  });

  it('응답을 TurnOutput으로 바꾼다. 대체 모델로 넘어갔는지 본다', () => {
    const plain = toTurnOutput({
      model: 'claude-opus-5-5',
      content: [{ type: 'text', text: '답' }],
      stop_reason: 'end_turn',
      usage: { input_tokens: 10, output_tokens: 2 },
    });
    expect(plain).toEqual({
      content: [{ type: 'text', text: '답' }],
      stopReason: 'end_turn',
      usage: { input_tokens: 10, output_tokens: 2 },
      model: 'claude-opus-5-5',
      fellBack: false,
    });

    const fell = toTurnOutput({
      model: 'claude-opus-4-8',
      content: [{ type: 'text', text: '답' }],
      stop_reason: 'end_turn',
      usage: { input_tokens: 10, output_tokens: 2, iterations: [{ type: 'message' }, { type: 'fallback_message' }] },
    });
    expect(fell.fellBack).toBe(true);
    expect(fell.model).toBe('claude-opus-4-8');

    const refused = toTurnOutput({
      model: 'claude-opus-5-5',
      content: [],
      stop_reason: 'refusal',
      usage: { input_tokens: 10, output_tokens: 0 },
    });
    expect(refused.stopReason).toBe('refusal');
  });
});
