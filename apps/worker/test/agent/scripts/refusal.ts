// ⑤ 거절: 대체 모델까지 거친 뒤에도 stop_reason이 refusal이다.
import { USAGE } from './helpers';
import type { FakeTurn } from '../../../src/claude/fake';

export function refusalScript(): FakeTurn[] {
  return [
    {
      content: [{ type: 'fallback', from: { model: 'claude-opus-5-5' }, to: { model: 'claude-opus-4-8' } }],
      stop_reason: 'refusal',
      usage: { ...USAGE, iterations: [{ type: 'message' }, { type: 'fallback_message' }] },
      model: 'claude-opus-4-8',
    },
  ];
}
