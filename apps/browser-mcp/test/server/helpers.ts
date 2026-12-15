// MCP 시험 도우미. 메모리 전송으로 클라이언트와 서버를 잇는다.
// 서버는 창 숨김, 임시 프로필, 가짜 사이트, 가짜 이름 풀이로 띄운다.
import { readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { ElicitRequestSchema, type CallToolResult, type ElicitResult } from '@modelcontextprotocol/sdk/types.js';
import { parseConfig, type Config } from '../../src/config';
import type { RequestEvent, TestDeps } from '../../src/deps';
import { createNeededServer, type NeededServer } from '../../src/server';
import { fakeResolve, tempDir } from '../browser/helpers';
import { buildSiteHandler, buildSocketHandler, type SocketReceived } from '../sites/index';

/** elicitation 요청을 받았을 때 답하는 함수 */
export type ElicitAnswer = (request: { message: string; requestedSchema: unknown }) => Promise<ElicitResult> | ElicitResult;

export interface McpHarness {
  client: Client;
  needed: NeededServer;
  config: Config;
  dir: string;
  requests: RequestEvent[];
  /** 가짜 웹소켓 서버가 받은 글 */
  socketReceived: SocketReceived[];
  /** 받은 elicitation 요청 */
  elicitations: { message: string; requestedSchema: unknown }[];
  /** 도구를 부른다 */
  call(name: string, args?: Record<string, unknown>): Promise<CallToolResult>;
  /** 기록 폴더의 모든 줄 */
  logLines(): Record<string, unknown>[];
  dispose(): Promise<void>;
}

export interface McpHarnessOptions {
  maxSpaces?: number;
  deps?: TestDeps;
  /** 주면 elicitation을 받는 클라이언트가 된다 */
  elicit?: ElicitAnswer;
  /** 클라이언트가 알리는 elicitation 기능. 기본 { form: {} } */
  elicitCapability?: Record<string, unknown>;
  /** 같은 dir을 주면 같은 프로필을 쓴다 */
  dir?: string;
}

export async function startMcp(options: McpHarnessOptions = {}): Promise<McpHarness> {
  const dir = options.dir ?? tempDir('needed-mcp-');
  const config = parseConfig(
    ['--headless', '--profile-dir', join(dir, 'profile'), '--log-dir', join(dir, 'logs'), '--max-spaces', String(options.maxSpaces ?? 5)],
    {},
    'linux',
    dir,
  );
  const requests: RequestEvent[] = [];
  const socketReceived: SocketReceived[] = [];
  const needed = createNeededServer(config, {
    siteHandler: buildSiteHandler(),
    socketHandler: buildSocketHandler(socketReceived),
    resolve: fakeResolve,
    sleep: async () => {},
    onRequest: (event) => requests.push(event),
    ...options.deps,
  });
  const elicitations: { message: string; requestedSchema: unknown }[] = [];
  const client = new Client(
    { name: 'test-client', version: '0.0.0' },
    options.elicit ? { capabilities: { elicitation: options.elicitCapability ?? { form: {} } } } : { capabilities: {} },
  );
  if (options.elicit) {
    const answer = options.elicit;
    client.setRequestHandler(ElicitRequestSchema, async (request) => {
      const params = request.params as { message: string; requestedSchema?: unknown };
      const seen = { message: params.message, requestedSchema: params.requestedSchema };
      elicitations.push(seen);
      return answer(seen);
    });
  }
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await Promise.all([needed.server.connect(serverSide), client.connect(clientSide)]);
  const logDir = join(dir, 'logs');
  return {
    client,
    needed,
    config,
    dir,
    requests,
    socketReceived,
    elicitations,
    call: async (name, args = {}) => (await client.callTool({ name, arguments: args })) as CallToolResult,
    logLines() {
      let names: string[];
      try {
        names = readdirSync(logDir);
      } catch {
        return [];
      }
      return names.flatMap((n) =>
        readFileSync(join(logDir, n), 'utf8')
          .split('\n')
          .filter(Boolean)
          .map((l) => JSON.parse(l) as Record<string, unknown>),
      );
    },
    async dispose() {
      await client.close().catch(() => {});
      await needed.server.close().catch(() => {});
      await needed.closed;
      if (!options.dir) rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** 결과의 첫 글 */
export function textOf(result: CallToolResult): string {
  const first = result.content.find((c) => c.type === 'text');
  return first && first.type === 'text' ? first.text : '';
}

/** 결과의 구조 자료 */
export function sc(result: CallToolResult): Record<string, unknown> & { status: string; reason?: string; say?: string; hint?: string; data?: Record<string, unknown>; space?: { id: string; name: string } } {
  return result.structuredContent as never;
}

/** 공간을 열고 번호를 준다 */
export async function openSpace(h: McpHarness, args: Record<string, unknown> = {}): Promise<string> {
  const result = await h.call('space_open', args);
  const id = sc(result).space?.id;
  if (!id) throw new Error(`공간을 열지 못함: ${textOf(result)}`);
  return id;
}

/** read_page 요소 중 글자가 맞는 것의 번호 */
export function refOf(result: CallToolResult, match: (el: { text: string; kind: string; field?: string }) => boolean): string {
  const elements = (sc(result).data?.elements ?? []) as { ref: string; text: string; kind: string; field?: string }[];
  const el = elements.find(match);
  if (!el) throw new Error(`요소를 못 찾음: ${JSON.stringify(elements.map((e) => e.text))}`);
  return el.ref;
}
