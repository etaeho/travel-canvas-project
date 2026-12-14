// space_cleanup(04의 4절). 오래 안 쓴 공간이나 모든 공간을 닫는다.
import { z } from 'zod';
import { DEFAULT_IDLE_MINUTES } from '../browser/manager';
import { defineTool } from './common';

export const spaceCleanupTool = defineTool({
  name: 'space_cleanup',
  title: 'AI 공간 정리 / Clean up AI spaces',
  inputSchema: {
    idleMinutes: z
      .number()
      .int()
      .min(1)
      .max(1440)
      .optional()
      .describe(`이만큼 안 쓴 공간을 닫는다(분, 기본 ${DEFAULT_IDLE_MINUTES}) / close spaces idle this many minutes`),
    all: z.boolean().optional().describe('모든 공간을 닫는다 / close all spaces'),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  async run(args, ctx) {
    const closed = await ctx.manager.cleanup({
      ...(args.idleMinutes !== undefined ? { idleMinutes: args.idleMinutes } : {}),
      ...(args.all !== undefined ? { all: args.all } : {}),
    });
    return { outcome: { status: 'ok', data: { closed } }, extras: { body: `닫은 공간: ${closed.length > 0 ? closed.join(', ') : '없음'}` } };
  },
});
