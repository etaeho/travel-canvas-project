// click 도구(05의 4-3절). 처리는 actions/click.ts.
import { click } from '../actions/click';
import { defineTool, refArg, spaceArg, withSpace } from './common';

export const clickTool = defineTool({
  name: 'click',
  title: '누르기 / Click',
  inputSchema: { space: spaceArg, ref: refArg },
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
  acts: true,
  async run(args, ctx) {
    return withSpace(ctx, args.space, async (space) => ({ outcome: await click(space, args.ref, ctx.manager.limiter) }));
  },
});
