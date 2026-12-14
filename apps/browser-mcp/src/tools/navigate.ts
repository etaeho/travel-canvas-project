// navigate 도구(05의 4-2절). 처리는 actions/navigate.ts.
import { z } from 'zod';
import { navigate } from '../actions/navigate';
import { defineTool, spaceArg, withSpace } from './common';

export const navigateTool = defineTool({
  name: 'navigate',
  title: '주소 열기 / Navigate',
  inputSchema: {
    space: spaceArg,
    url: z.string().max(2048).describe('열 주소(http, https) / URL to open'),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  acts: true,
  async run(args, ctx) {
    const run = await withSpace(ctx, args.space, async (space) => ({ outcome: await navigate(space, args.url, ctx.manager.limiter) }));
    return { ...run, logUrl: args.url };
  },
});
