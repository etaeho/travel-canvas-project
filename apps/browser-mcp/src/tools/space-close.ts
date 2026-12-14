// space_close(04의 4절). 열린 공간이 0이 되면 브라우저를 닫는다. 로그인은 프로필에 남는다.
import { defineTool, spaceArg, withSpace } from './common';

export const spaceCloseTool = defineTool({
  name: 'space_close',
  title: 'AI 공간 닫기 / Close AI space',
  inputSchema: { space: spaceArg },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  async run(args, ctx) {
    const space = ctx.manager.getSpace(args.space);
    if (space && space.state !== 'open') {
      // 사용자가 이미 닫았다. 목록에서 지운다
      await ctx.manager.closeSpace(space.id);
      return { space, outcome: { status: 'ok', space: { id: space.id, name: space.name }, data: { closed: false } } };
    }
    return withSpace(
      ctx,
      args.space,
      async (s) => {
        const ref = { id: s.id, name: s.name };
        const closed = await ctx.manager.closeSpace(s.id);
        return { outcome: { status: 'ok', space: ref, data: { closed } } };
      },
      { checkDialog: false },
    );
  },
});
