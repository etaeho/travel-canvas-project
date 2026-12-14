// MCP 서버(05의 3절, 4-1절). 도구를 등록하고, 결과 모양을 통일하고, 호출마다 기록 한 줄을 남긴다.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { maskSecretText } from '@needed/browser-core';
import { createBrowserManager, type BrowserManager } from './browser/manager';
import type { Space } from './browser/space';
import type { Config } from './config';
import type { TestDeps } from './deps';
import { createWorkLog, toLogPath, type WorkLog } from './log/work-log';
import { toCallToolResult } from './outcome';
import { DESCRIPTIONS } from './tools/descriptions';
import { OUTCOME_SHAPE, type ToolContext, type ToolDef, type ToolRun } from './tools/common';
import { askUserTool } from './tools/ask-user';
import { clickTool } from './tools/click';
import { navigateTool } from './tools/navigate';
import { pressKeyTool } from './tools/press-key';
import { readPageTool } from './tools/read-page';
import { screenshotTool } from './tools/screenshot';
import { spaceCleanupTool } from './tools/space-cleanup';
import { spaceCloseTool } from './tools/space-close';
import { spaceListTool } from './tools/space-list';
import { spaceOpenTool } from './tools/space-open';
import { typeTool } from './tools/type';
import type { ToolOutcome } from './types';

export const SERVER_NAME = 'needed-browser';
export const SERVER_VERSION = '0.1.0';

/** ask_user 기다림(04의 10절) */
export const ASK_TIMEOUT_MS = 10 * 60_000;

/** 같은 거부를 되풀이할 때 덧붙이는 안내(03의 5절) */
export const REPEAT_HINT = '같은 동작이 계속 거부됩니다. 사용자에게 물으세요.';
/** 몇 번째 거부부터 안내하나 */
const REPEAT_FROM = 3;

export interface NeededServer {
  server: McpServer;
  manager: BrowserManager;
  workLog: WorkLog;
  /** 연결이 끊긴 뒤 브라우저를 닫고 잠금을 풀면 풀린다 */
  closed: Promise<void>;
}

const TOOLS = [
  spaceOpenTool,
  spaceListTool,
  spaceCloseTool,
  spaceCleanupTool,
  navigateTool,
  readPageTool,
  clickTool,
  typeTool,
  pressKeyTool,
  screenshotTool,
  askUserTool,
] as unknown as ToolDef[];

/**
 * 같은 거부를 센다. 세 번째부터 안내를 붙인다.
 * 동작 도구가 거부 없이 끝나면 다시 센다. 읽기 도구(read_page 등)는 수를 바꾸지 않는다.
 */
function countRefusal(space: Space, tool: ToolDef, args: Record<string, unknown>, out: ToolOutcome): void {
  const refused = out.status === 'refused' || (out.status === 'needs_user' && out.reason !== 'waiting-for-user');
  if (!refused) {
    if (tool.acts) space.repeatedRefusals = null;
    return;
  }
  const target = typeof args.url === 'string' ? args.url : '';
  const key = `${tool.name}|${out.reason ?? ''}|${target}`;
  const prev = space.repeatedRefusals;
  space.repeatedRefusals = prev?.key === key ? { key, count: prev.count + 1 } : { key, count: 1 };
  if (space.repeatedRefusals.count >= REPEAT_FROM) out.hint = REPEAT_HINT;
}

export function createNeededServer(config: Config, deps: TestDeps = {}): NeededServer {
  const now = deps.now ?? Date.now;
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });
  const manager = createBrowserManager(config, deps);
  const workLog = createWorkLog({ dir: config.logDir, days: config.logDays, now });
  // 프로세스 시작 때 오래된 기록을 지운다(04의 9절)
  workLog.prune();

  const ctx: ToolContext = { manager, config, server, askTimeoutMs: deps.askTimeoutMs ?? ASK_TIMEOUT_MS };

  for (const tool of TOOLS) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: DESCRIPTIONS[tool.name],
        inputSchema: tool.inputSchema,
        outputSchema: OUTCOME_SHAPE,
        annotations: { title: tool.title, ...tool.annotations },
      },
      (async (args: Record<string, unknown>): Promise<CallToolResult> => {
        const started = Date.now();
        let run: ToolRun;
        try {
          run = await tool.run(args, ctx);
        } catch (error) {
          // 처리 함수가 놓친 오류. type의 글이 섞일 수 있어 type은 오류 글을 넣지 않는다
          const message = error instanceof Error ? (error.message.split('\n')[0] ?? '') : String(error);
          run = { outcome: { status: 'error', reason: 'internal', ...(tool.name === 'type' ? {} : { data: { message: maskSecretText(message) } }) } };
        }
        const { outcome } = run;
        const space = run.space;
        if (space) {
          countRefusal(space, tool, args, outcome);
          if (space.state === 'open') space.touch();
        }
        const where = toLogPath(run.logUrl ?? outcome.url ?? null);
        workLog.write({
          at: new Date(now()).toISOString(),
          space: space?.id ?? (typeof args.space === 'string' ? args.space.slice(0, 20) : null),
          tool: tool.name,
          site: where.site,
          path: where.path,
          status: outcome.status,
          reason: outcome.reason ?? null,
          ms: Date.now() - started,
        });
        return toCallToolResult(outcome, run.extras);
      }) as never,
    );
  }

  // 연결이 끊기거나 서버를 닫으면 브라우저를 닫고(쿠키 저장) 잠금을 푼다
  let finish!: () => void;
  const closed = new Promise<void>((resolve) => {
    finish = resolve;
  });
  let shuttingDown: Promise<void> | null = null;
  server.server.onclose = () => {
    shuttingDown ??= manager
      .shutdown()
      .catch((error: unknown) => {
        process.stderr.write(`needed-browser: 브라우저를 닫지 못했습니다. ${error instanceof Error ? error.message : String(error)}\n`);
      })
      .then(finish);
  };

  return { server, manager, workLog, closed };
}

export function createServer(config: Config, deps: TestDeps = {}): McpServer {
  return createNeededServer(config, deps).server;
}
