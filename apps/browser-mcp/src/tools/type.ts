// type 도구(05의 4-4절). 처리는 actions/type.ts. 쓴 글은 결과와 기록에 넣지 않는다.
// 1000자 제한과 줄바꿈은 입력 스키마가 아니라 처리에서 본다. 이유 코드(text-too-long, newline-in-text)로 답하기 위해서다.
import { z } from 'zod';
import { typeText } from '../actions/type';
import { defineTool, refArg, spaceArg, withSpace } from './common';

export const typeTool = defineTool({
  name: 'type',
  title: '칸에 쓰기 / Type',
  inputSchema: {
    space: spaceArg,
    ref: refArg,
    text: z.string().describe('쓸 글. 1000자까지, 줄바꿈 없이 / text to type, up to 1000 characters, no newlines'),
    clear: z.boolean().optional().describe('먼저 칸을 비운다(기본 true) / clear the field first (default true)'),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  acts: true,
  async run(args, ctx) {
    return withSpace(ctx, args.space, async (space) => ({
      outcome: await typeText(space, args.ref, args.text, args.clear ?? true, ctx.manager.limiter),
    }));
  },
});
