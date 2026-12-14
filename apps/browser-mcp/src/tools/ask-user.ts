// ask_user 도구(05의 4-8절). 처리는 ask/ask-user.ts.
import { z } from 'zod';
import { errorOutcome } from '../actions/common';
import { askUser } from '../ask/ask-user';
import { defineTool, spaceArg, withSpace } from './common';

export const askUserTool = defineTool({
  name: 'ask_user',
  title: '사용자에게 묻기 / Ask user',
  inputSchema: {
    space: spaceArg,
    kind: z.enum(['login', 'final-step', 'confirm']).describe('로그인, 마지막 단계, 그 밖의 확인 / what the user should do'),
    message: z.string().max(300).describe('사용자에게 보일 말. 비밀번호·카드·인증번호를 묻지 않는다 / message for the user; never ask for secrets'),
  },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  async run(args, ctx) {
    return withSpace(ctx, args.space, async (space) => {
      try {
        const asked = await askUser(ctx.server, space, { kind: args.kind, message: args.message }, { timeoutMs: ctx.askTimeoutMs });
        return { outcome: asked.outcome, ...(asked.body ? { extras: { body: asked.body } } : {}) };
      } catch (error) {
        return { outcome: await errorOutcome(space, error) };
      }
    });
  },
});
