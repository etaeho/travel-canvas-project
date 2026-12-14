// apps/api 서버(04의 3절). Node http 하나로 돈다.
// 모든 요청에 초대 암호를 묻는다. GET /api/health만 예외이고, 키가 있는지는 알리지 않는다.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Place } from '@needed/core';
import type { AgentInfo, LookupBatchRequest, LookupRequest, LookupResult, LookupTask, StreamEvent } from '@needed/lookup';
import { sendError, sendJson, isId, isUuid } from './http';
import { createInviteGuard, type InviteGuard } from './invite';
import { handleLookups } from './routes/lookups';
import { clearTrail, getShot, getSpace, getTrail, stopAgent } from './routes/spaces';
import type { SpaceStore } from './space-store';

export const INVITE_HEADER = 'x-needed-invite';

/** 서버가 runBatch에 넘기는 것. 나머지(실행기, Claude, 풀)는 main.ts가 채운다 */
export interface ApiBatchContext {
  emit: (event: StreamEvent) => void;
  signal: AbortSignal;
  onAgent: (info: AgentInfo) => void;
  findCached: (request: LookupRequest, tasks: LookupTask[]) => LookupResult | null;
  finalize: (result: LookupResult) => LookupResult;
  saveShot: (agentId: string, jpeg: Uint8Array) => string | null | Promise<string | null>;
}

export type ApiRunBatch = (batch: LookupBatchRequest, ctx: ApiBatchContext) => Promise<unknown>;

export interface AppOptions {
  runBatch: ApiRunBatch;
  pool: { stop(agentId: string): boolean };
  store: SpaceStore;
  /** NEEDED_INVITE_CODE. 없으면 모든 요청을 거절한다 */
  inviteCode: string | undefined;
  places: ReadonlyMap<string, Place>;
  /** Claude를 쓸 수 있는가(키 또는 가짜 모드). 기본 참 */
  aiAvailable?: boolean;
  invite?: InviteGuard;
}

export interface AppDeps {
  runBatch: ApiRunBatch;
  pool: { stop(agentId: string): boolean };
  store: SpaceStore;
  places: ReadonlyMap<string, Place>;
  aiAvailable: boolean;
}

export type RequestHandler = (req: IncomingMessage, res: ServerResponse) => void;

export function createApp(options: AppOptions): RequestHandler {
  const invite = options.invite ?? createInviteGuard({ code: options.inviteCode });
  const deps: AppDeps = {
    runBatch: options.runBatch,
    pool: options.pool,
    store: options.store,
    places: options.places,
    aiAvailable: options.aiAvailable ?? true,
  };

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const method = req.method ?? 'GET';
    const path = new URL(req.url ?? '/', 'http://localhost').pathname.replace(/\/+$/, '');

    if (method === 'GET' && path === '/api/health') return sendJson(res, 200, { ok: true });
    if (!path.startsWith('/api/')) return sendError(res, 404, 'not_found', '없는 주소입니다');

    const header = req.headers[INVITE_HEADER];
    const check = invite.check(req.socket.remoteAddress ?? 'unknown', Array.isArray(header) ? header[0] : header);
    if (check === 'locked') return sendError(res, 429, 'bad_invite', '암호를 여러 번 틀렸습니다. 10분 뒤에 다시 해 주세요');
    if (check === 'bad') return sendError(res, 401, 'bad_invite', '초대 암호가 맞지 않습니다');

    if (method === 'POST' && path === '/api/lookups') return handleLookups(req, res, deps);

    const parts = path.split('/').slice(1); // ['api', 'spaces', id, ...]
    if (parts[0] === 'api' && parts[1] === 'spaces' && parts.length >= 3) {
      const spaceId = parts[2];
      if (!isUuid(spaceId)) return sendError(res, 400, 'bad_request', 'spaceId는 UUID입니다');
      const space = spaceId.toLowerCase();
      const rest = parts.slice(3);
      if (method === 'GET' && rest.length === 0) return getSpace(res, deps, space);
      if (method === 'DELETE' && rest.length === 1 && rest[0] === 'trail') return clearTrail(res, deps, space);
      if (rest[0] === 'agents' && isId(rest[1])) {
        if (method === 'GET' && rest.length === 3 && rest[2] === 'trail') return getTrail(res, deps, space, rest[1]);
        if (method === 'POST' && rest.length === 3 && rest[2] === 'stop') return stopAgent(res, deps, space, rest[1]);
      }
      if (method === 'GET' && rest.length === 2 && rest[0] === 'shots' && isId(rest[1])) return getShot(res, deps, space, rest[1]);
    }
    return sendError(res, 404, 'not_found', '없는 주소입니다');
  }

  return (req, res) => {
    route(req, res).catch(() => {
      if (!res.headersSent) sendError(res, 500, 'internal', '서버 오류가 났습니다');
      else if (!res.writableEnded) res.end();
    });
  };
}
