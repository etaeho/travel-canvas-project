// 여행 묶음 요청(04의 3-3절). 모두 암호가 필요하다(server.ts가 먼저 본다).
import type { ServerResponse } from 'node:http';
import { sendError, sendJson } from '../http';
import type { AppDeps } from '../server';

export function getSpace(res: ServerResponse, deps: AppDeps, spaceId: string): void {
  const space = deps.store.getSpace(spaceId);
  if (!space) return sendError(res, 404, 'not_found', '이 여행 묶음에는 아직 결과가 없습니다');
  sendJson(res, 200, space);
}

export function getTrail(res: ServerResponse, deps: AppDeps, spaceId: string, agentId: string): void {
  sendJson(res, 200, { steps: deps.store.getTrail(spaceId, agentId) });
}

export function getShot(res: ServerResponse, deps: AppDeps, spaceId: string, shotId: string): void {
  const jpeg = deps.store.getShot(spaceId, shotId);
  if (!jpeg) return sendError(res, 404, 'not_found', '사진이 없습니다');
  res.writeHead(200, {
    'content-type': 'image/jpeg',
    'content-length': String(jpeg.byteLength),
    'cache-control': 'no-store',
    'content-disposition': 'inline',
  });
  res.end(Buffer.from(jpeg));
}

export function clearTrail(res: ServerResponse, deps: AppDeps, spaceId: string): void {
  const out = deps.store.clearTrail(spaceId);
  if (!out.ok) return sendError(res, 409, 'busy', '지금 일하는 AI가 끝난 뒤 정리할 수 있습니다');
  sendJson(res, 200, { ok: true });
}

/** AI 하나 멈추기. 그 묶음의 AI일 때만 */
export function stopAgent(res: ServerResponse, deps: AppDeps, spaceId: string, agentId: string): void {
  const known = deps.store.getSpace(spaceId)?.agents.some((a) => a.agentId === agentId) ?? false;
  if (!known) return sendError(res, 404, 'not_found', '이 여행 묶음에 그 AI가 없습니다');
  sendJson(res, 200, { stopped: deps.pool.stop(agentId) });
}
