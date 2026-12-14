// space_list(04의 4절). 사용자가 닫은 공간은 한 번 보이고 지운다.
import { defineTool, spaceListText, spaceSummaries } from './common';

export const spaceListTool = defineTool({
  name: 'space_list',
  title: 'AI 공간 목록 / List AI spaces',
  inputSchema: {},
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  async run(_args, ctx) {
    const spaces = spaceSummaries(ctx.manager);
    return { outcome: { status: 'ok', data: { spaces } }, extras: { body: spaceListText(spaces) } };
  },
});
