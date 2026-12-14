// 응답 도우미. 오류 응답 모양은 { error: { code, message } }.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { LookupErrorCode } from '@needed/lookup';

/** 요청 본문 상한. 항목 30개도 넉넉히 들어간다 */
export const MAX_BODY_BYTES = 256 * 1024;

export function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(text);
}

export function sendError(res: ServerResponse, status: number, code: LookupErrorCode | 'not_found', message: string): void {
  sendJson(res, status, { error: { code, message } });
}

export class BodyError extends Error {}

/** 본문을 JSON으로 읽는다. 너무 크거나 JSON이 아니면 BodyError */
export async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = chunk as Buffer;
    size += buf.byteLength;
    if (size > MAX_BODY_BYTES) throw new BodyError('요청이 너무 큽니다');
    chunks.push(buf);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new BodyError('JSON이 아닙니다');
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID = /^[A-Za-z0-9_-]{1,100}$/;

export const isUuid = (s: unknown): s is string => typeof s === 'string' && UUID.test(s);
export const isId = (s: unknown): s is string => typeof s === 'string' && ID.test(s);
