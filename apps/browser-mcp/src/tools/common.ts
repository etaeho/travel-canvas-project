// 도구 정의가 함께 쓰는 것: 출력 스키마, 공간 찾기, 결과 모양(05의 4-1절 2).
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolAnnotations } from '@modelcontextprotocol/sdk/types.js';
import { maskSecretText } from '@needed/browser-core';
import { z } from 'zod';
import type { BrowserManager } from '../browser/manager';
import type { Space } from '../browser/space';
import type { Config } from '../config';
import type { ResultExtras } from '../outcome';
import type { ToolOutcome } from '../types';
import type { ToolName } from './descriptions';

/** 모든 도구의 출력 스키마(04의 4-1절 ToolOutcome) */
export const OUTCOME_SHAPE = {
  status: z.enum(['ok', 'needs_user', 'refused', 'blocked', 'error']),
  reason: z.string().optional(),
  space: z.object({ id: z.string(), name: z.string() }).optional(),
  url: z.string().optional(),
  title: z.string().optional(),
  say: z.string().optional(),
  hint: z.string().optional(),
  data: z.record(z.string(), z.unknown()).optional(),
};

/** 공간 번호 입력 */
export const spaceArg = z.string().min(1).max(20).describe("공간 번호 / space id (e.g. 's1')");
/** 요소 번호 입력 */
export const refArg = z.string().min(1).max(20).describe("read_page의 요소 번호 / element ref from read_page (e.g. 'e3')");

export interface ToolContext {
  manager: BrowserManager;
  config: Config;
  /** ask_user가 elicitation을 보낼 서버 */
  server: McpServer;
  askTimeoutMs: number;
}

export interface ToolRun {
  outcome: ToolOutcome;
  extras?: ResultExtras;
  /** 다룬 공간. 기록, lastUsedAt, 되풀이 거부에 쓴다 */
  space?: Space;
  /** 기록에 남길 주소. 없으면 결과의 주소 */
  logUrl?: string;
}

export interface ToolDef<S extends z.ZodRawShape = z.ZodRawShape> {
  name: ToolName;
  title: string;
  inputSchema: S;
  annotations: ToolAnnotations;
  /** 페이지에 무언가 하는 동작 도구인가. 동작이 되면 되풀이 거부 수를 지운다 */
  acts?: boolean;
  run(args: z.infer<z.ZodObject<S>>, ctx: ToolContext): Promise<ToolRun>;
}

export function defineTool<S extends z.ZodRawShape>(def: ToolDef<S>): ToolDef<S> {
  return def;
}

/** 공간 요약. 결과와 목록에 쓴다 */
export function spaceSummaries(manager: BrowserManager): Record<string, unknown>[] {
  return manager.listSpaces().map((s) => ({
    id: s.id,
    name: s.name,
    state: s.state,
    url: maskSecretText(s.url),
    lastUsedAt: new Date(s.lastUsedAt).toISOString(),
  }));
}

/** 공간 목록 글 */
export function spaceListText(spaces: Record<string, unknown>[]): string {
  if (spaces.length === 0) return '[공간]\n없음';
  const state = (s: unknown) => (s === 'open' ? '열림' : s === 'closed-by-user' ? '사용자가 닫음' : '닫힘');
  return ['[공간]', ...spaces.map((s) => `${String(s.id)} "${String(s.name)}" ${state(s.state)}${s.url ? ` ${String(s.url)}` : ''}`)].join('\n');
}

const SAY_WINDOW_CLOSED = (space: Space) => `'${space.name}' 창이 닫혔습니다. 계속하려면 새 공간을 여세요.`;
const SAY_DIALOG = (space: Space) => `사용자 확인 대기: '${space.name}' 창에 뜬 알림 창에 답해 주세요. 마치면 알려 주세요.`;

/**
 * 공간을 찾아 fn을 돌린다. 없으면 unknown-space와 목록, 닫혔으면 window-closed.
 * 사람에게 둔 알림 창이 열려 있으면 페이지를 다룰 수 없어 사용자에게 답을 부탁한다.
 */
export async function withSpace(
  ctx: ToolContext,
  id: string,
  fn: (space: Space) => Promise<Omit<ToolRun, 'space'>>,
  options: { checkDialog?: boolean } = {},
): Promise<ToolRun> {
  const space = ctx.manager.getSpace(id);
  if (!space) {
    const spaces = spaceSummaries(ctx.manager);
    return {
      outcome: {
        status: 'error',
        reason: 'unknown-space',
        say: `공간 ${id}이(가) 없습니다. MCP가 다시 시작됐다면 창이 모두 닫혔습니다. 로그인은 남아 있습니다.`,
        data: { spaces },
      },
      extras: { body: spaceListText(spaces) },
    };
  }
  const ref = { id: space.id, name: space.name };
  if (space.state !== 'open' || space.page.isClosed()) {
    return { space, outcome: { status: 'error', reason: 'window-closed', space: ref, say: SAY_WINDOW_CLOSED(space) } };
  }
  if (space.asking) {
    return {
      space,
      outcome: {
        status: 'needs_user',
        reason: 'waiting-for-user',
        space: ref,
        say: `사용자 확인 대기: '${space.name}' 창에서 사용자의 답을 기다리는 중입니다.`,
      },
    };
  }
  if ((options.checkDialog ?? true) && (await space.dialogOpen())) {
    return { space, outcome: { status: 'needs_user', reason: 'waiting-for-user', space: ref, say: SAY_DIALOG(space) } };
  }
  const run = await fn(space);
  return { space, ...withSocketData(space, withLateFinalStep(space, run)) };
}

/**
 * AI 동작이 끝난 뒤 지켜보는 동안 끊은 마지막 단계 요청을 이 결과에 알린다(검수 지적 5).
 * 정상 결과였으면 needs_user, final-step으로 바꾼다. 사람이 직접 진행해야 한다.
 */
function withLateFinalStep(space: Space, run: Omit<ToolRun, 'space'>): Omit<ToolRun, 'space'> {
  const late = space.lateFinalStepHits.splice(0);
  if (late.length === 0) return run;
  const outcome: ToolOutcome = { ...run.outcome, data: { ...run.outcome.data, lateFinalStep: late.map(maskSecretText) } };
  if (outcome.status === 'ok') {
    outcome.status = 'needs_user';
    outcome.reason = 'final-step';
    outcome.say = `'${space.name}' 창의 페이지가 AI 동작 뒤에 마지막 단계 요청을 보내려 해서 막았습니다. 내용을 보시고 직접 진행해 주세요.`;
  }
  return { ...run, outcome };
}

/**
 * 웹소켓으로 다른 사이트에서 읽은 값을 보내려다 버린 글을 이 결과에 알린다(D16).
 * 정상 결과였으면 needs_user, cross-site-data로 바꾼다. 글 내용은 넣지 않고 주소만 넣는다.
 */
function withSocketData(space: Space, run: Omit<ToolRun, 'space'>): Omit<ToolRun, 'space'> {
  const dropped = space.socketDataHits.splice(0);
  if (dropped.length === 0) return run;
  const outcome: ToolOutcome = { ...run.outcome, data: { ...run.outcome.data, socketDropped: dropped.map(maskSecretText) } };
  if (outcome.status === 'ok') {
    outcome.status = 'needs_user';
    outcome.reason = 'cross-site-data';
    outcome.say = `'${space.name}' 창의 페이지가 읽은 값을 다른 사이트로 보내려 해서 막았습니다. 보내도 되는 값이면 직접 진행해 주세요.`;
  }
  return { ...run, outcome };
}
