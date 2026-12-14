// POST /api/lookups(04의 3-1, 3-2절). 요청 하나에 같은 응답으로 진행과 결과를 SSE로 흘려보낸다.
// 연결이 끊기면 모든 AI를 멈춘다(전체 취소).
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Category } from '@needed/core';
import { findConflicts, type LookupBatchRequest, type LookupRequest, type LookupTask, type StreamEvent } from '@needed/lookup';
import { BodyError, isUuid, readJson, sendError } from '../http';
import { KEEP_ALIVE_MS, sseComment, sseWrite } from '../sse';
import type { AppDeps } from '../server';

export const MAX_ITEMS = 30;
const CATEGORIES: readonly Category[] = ['sight', 'meal', 'cafe', 'bar', 'activity', 'stay'];
const TASKS: readonly LookupTask[] = ['place', 'route', 'reviews', 'booking'];

export type ParseBatchResult = { ok: true; batch: LookupBatchRequest } | { ok: false; message: string };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown, max = 200): v is string => typeof v === 'string' && v.trim() !== '' && v.length <= max;
const isCoord = (v: unknown): v is number | null => v === null || (typeof v === 'number' && Number.isFinite(v));

function parseItem(raw: unknown): LookupRequest | string {
  if (!isRecord(raw)) return '항목이 객체가 아닙니다';
  const { placeId, place, date, from, tasks, fresh } = raw;
  if (placeId !== null && !isText(placeId, 100)) return 'placeId가 틀렸습니다';
  if (!isRecord(place)) return 'place가 없습니다';
  if (!isText(place.name)) return '장소 이름이 없습니다';
  if (!CATEGORIES.includes(place.category as Category)) return '장소 종류가 틀렸습니다';
  if (!isText(place.city, 50)) return '도시가 없습니다';
  if (place.address !== null && !isText(place.address, 300)) return '주소가 틀렸습니다';
  if (!isCoord(place.lat) || !isCoord(place.lng)) return '좌표가 틀렸습니다';
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return '날짜는 YYYY-MM-DD입니다';
  let fromValue: LookupRequest['from'] = null;
  if (from !== null) {
    if (!isRecord(from) || !isText(from.name) || !isCoord(from.lat) || !isCoord(from.lng)) return '앞 장소가 틀렸습니다';
    if (from.mode !== 'walk' && from.mode !== 'car') return '이동 수단은 walk 또는 car입니다';
    fromValue = { name: from.name, lat: from.lat, lng: from.lng, mode: from.mode };
  }
  if (tasks !== undefined && (!Array.isArray(tasks) || !tasks.every((t) => TASKS.includes(t as LookupTask)))) return '할 일이 틀렸습니다';
  if (fresh !== undefined && typeof fresh !== 'boolean') return 'fresh는 참·거짓입니다';
  return {
    placeId: (placeId as string | null) ?? null,
    place: {
      name: place.name,
      category: place.category as Category,
      city: place.city,
      address: (place.address as string | null) ?? null,
      lat: place.lat,
      lng: place.lng,
    },
    date,
    from: fromValue,
    ...(tasks !== undefined ? { tasks: [...new Set(tasks as LookupTask[])] } : {}),
    ...(fresh !== undefined ? { fresh } : {}),
  };
}

/** 요청 모양 검사(05의 4-1절 2단계). 받은 값 중 아는 칸만 옮긴다 */
export function parseBatch(body: unknown): ParseBatchResult {
  if (!isRecord(body)) return { ok: false, message: '요청이 객체가 아닙니다' };
  if (!isUuid(body.spaceId)) return { ok: false, message: 'spaceId는 UUID입니다' };
  const items = body.items;
  if (!Array.isArray(items) || items.length < 1 || items.length > MAX_ITEMS) {
    return { ok: false, message: `items는 1개에서 ${MAX_ITEMS}개입니다` };
  }
  const parsed: LookupRequest[] = [];
  for (const [i, raw] of items.entries()) {
    const item = parseItem(raw);
    if (typeof item === 'string') return { ok: false, message: `items[${i}]: ${item}` };
    parsed.push(item);
  }
  return { ok: true, batch: { spaceId: (body.spaceId as string).toLowerCase(), items: parsed } };
}

export async function handleLookups(req: IncomingMessage, res: ServerResponse, deps: AppDeps): Promise<void> {
  let body: unknown;
  try {
    body = await readJson(req);
  } catch (error) {
    if (error instanceof BodyError) return sendError(res, 400, 'bad_request', error.message);
    throw error;
  }
  const parsed = parseBatch(body);
  if (!parsed.ok) return sendError(res, 400, 'bad_request', parsed.message);
  if (!deps.aiAvailable) return sendError(res, 503, 'no_ai', '지금은 알아보기를 쓸 수 없습니다');

  const { batch } = parsed;
  const { store, places } = deps;
  const controller = new AbortController();
  let finished = false;
  // 응답을 다 쓰기 전에 연결이 닫히면 모두 멈춘다
  const onClose = () => {
    if (!finished) controller.abort();
  };
  res.on('close', onClose);
  req.socket.on('close', onClose);

  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-store',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });
  res.flushHeaders();
  const keepAlive = setInterval(() => {
    if (!res.writableEnded) sseComment(res, 'keep-alive');
  }, KEEP_ALIVE_MS);

  const emit = (event: StreamEvent) => {
    if (event.type === 'step') store.putStep(batch.spaceId, event.step);
    if (!res.writableEnded && !controller.signal.aborted) sseWrite(res, event.type, event);
  };

  try {
    await deps.runBatch(batch, {
      emit,
      signal: controller.signal,
      onAgent: (info) => store.putAgent(batch.spaceId, info),
      findCached: (request, tasks) => store.findCached(batch.spaceId, request, tasks),
      saveShot: (agentId, jpeg) => store.putShot(batch.spaceId, agentId, jpeg),
      finalize: (result) => {
        const place = result.request.placeId === null ? undefined : places.get(result.request.placeId);
        const final = place ? { ...result, conflicts: findConflicts(place, result.fields) } : result;
        store.putResult(final);
        return final;
      },
    });
  } catch {
    emit({ type: 'error', code: 'internal', message: '알아보기 중 오류가 났습니다' });
  } finally {
    finished = true;
    req.socket.off('close', onClose);
    clearInterval(keepAlive);
    if (!res.writableEnded) res.end();
  }
}
