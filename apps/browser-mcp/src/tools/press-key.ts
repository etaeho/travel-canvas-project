// press_key 도구(05의 4-5절). 처리는 actions/press-key.ts.
// 받지 않는 키는 입력 스키마가 아니라 처리에서 거른다. key-not-allowed와 받는 키 목록으로 답하기 위해서다.
import { z } from 'zod';
import { ALLOWED_KEYS, pressKey } from '../actions/press-key';
import { defineTool, refArg, spaceArg, withSpace } from './common';

export const pressKeyTool = defineTool({
  name: 'press_key',
  title: '키 누르기 / Press key',
  inputSchema: {
    space: spaceArg,
    key: z.string().max(20).describe(`누를 키 하나 / one key: ${ALLOWED_KEYS.join(', ')}`),
    ref: refArg.optional().describe('먼저 초점을 둘 요소 번호 / element ref to focus first'),
  },
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
  acts: true,
  async run(args, ctx) {
    return withSpace(ctx, args.space, async (space) => ({ outcome: await pressKey(space, args.key, ctx.manager.limiter, args.ref) }));
  },
});
