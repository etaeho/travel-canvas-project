// space_open(04의 4절, 05의 4-9절). 처음 부르면 브라우저를 띄운다.
import { z } from 'zod';
import { outcome } from '../actions/common';
import { navigate } from '../actions/navigate';
import { ToolError, type ToolOutcome } from '../types';
import { defineTool, spaceListText, spaceSummaries } from './common';

/** 공간을 열지 못했을 때 사용자에게 전할 문장(03의 6절) */
const OPEN_SAY: Partial<Record<string, string>> = {
  'profile-in-use': '다른 AI 도구가 이 브라우저를 쓰는 중입니다. 그 도구를 끝내거나 --profile-dir로 다른 폴더를 주세요.',
  'browser-not-installed': '브라우저가 설치되지 않았습니다. `npx playwright install chromium`을 실행해 주세요.',
  'no-display': '창을 띄울 화면이 없습니다. 화면이 없는 컴퓨터에서는 --headless로만 쓸 수 있습니다.',
};

export const spaceOpenTool = defineTool({
  name: 'space_open',
  title: 'AI 공간 열기 / Open AI space',
  inputSchema: {
    name: z.string().max(40).optional().describe('창 제목 앞에 붙는 공간 이름 / space name shown in the window title'),
    url: z.string().max(2048).optional().describe('열자마자 갈 주소 / URL to open right away'),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  acts: true,
  async run(args, ctx) {
    let space;
    try {
      space = await ctx.manager.openSpace(args.name !== undefined ? { name: args.name } : {});
    } catch (error) {
      if (error instanceof ToolError && error.reason === 'space-limit') {
        const spaces = spaceSummaries(ctx.manager);
        const out: ToolOutcome = {
          status: 'refused',
          reason: 'space-limit',
          say: `AI 공간은 ${ctx.config.maxSpaces}개까지 열 수 있습니다.`,
          data: { spaces },
        };
        return { outcome: out, extras: { body: spaceListText(spaces) } };
      }
      const reason = error instanceof ToolError ? error.reason : 'internal';
      const say = OPEN_SAY[reason];
      const out: ToolOutcome = { status: 'error', reason, ...(say ? { say } : {}) };
      if (reason === 'internal' && error instanceof Error) out.data = { message: error.message.split('\n')[0] ?? '' };
      return { outcome: out, ...(args.url ? { logUrl: args.url } : {}) };
    }
    if (args.url !== undefined) {
      return { space, outcome: await navigate(space, args.url, ctx.manager.limiter), logUrl: args.url };
    }
    return { space, outcome: await outcome(space, 'ok') };
  },
});
