// 일정 전체 알아보기(03의 S13, 05의 4-5절). 일정을 요청 목록으로 바꾸고, 흘러오는 이벤트로 장소별 상태를 모은다.
// 화면에 기대지 않는 순수 함수만 둔다.
import type { Place, Plan, TripRequest } from '@needed/core';
import type { AgentState, LookupRequest, LookupResult, StreamEvent, TrailStep } from '@needed/lookup';
import { hasFindings } from './format';
import { fromPlace, lookupRequest, resultKey } from './request';

export interface BatchItem {
  /** 장소 열쇠(resultKey). 고르기 목록의 열쇠이기도 하다 */
  key: string;
  name: string;
  request: LookupRequest;
  /** 고른 숙소 */
  stay: boolean;
}

/**
 * 일정의 장소마다 요청 하나. 그날 바로 앞 장소를 from으로 넣는다.
 * 같은 장소가 두 번 나오면 처음 것만(숙소는 첫날 끝과 둘째 날 처음에 나온다).
 * 고른 숙소가 일정에 없으면 첫날, 앞 장소 없이 더한다.
 */
export function batchItemsFromPlan(plan: Plan, request: Pick<TripRequest, 'city' | 'startDate' | 'stayId'>, places: Place[]): BatchItem[] {
  const byId = new Map(places.map((p) => [p.id, p]));
  const out: BatchItem[] = [];
  const seen = new Set<string>();
  const add = (req: LookupRequest, stay: boolean) => {
    const key = resultKey(req);
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ key, name: req.place.name, request: req, stay });
  };
  for (const day of plan.days) {
    day.items.forEach((item, i) => {
      const place = byId.get(item.placeId) ?? {
        id: item.placeId,
        name: item.name,
        category: item.category,
        address: null,
        lat: null,
        lng: null,
      };
      const prev = day.items[i - 1];
      const from = prev ? fromPlace(byId.get(prev.placeId), prev.name, item.legFromPrev?.mode ?? 'car') : null;
      add(lookupRequest(place, request.city, day.date, from), item.category === 'stay');
    });
  }
  const stay = request.stayId ? byId.get(request.stayId) : undefined;
  if (stay) add(lookupRequest(stay, request.city, request.startDate, null), true);
  return out;
}

/** 처음에 고른 것: 최근 결과가 있는 곳은 빼고 나머지 모두(03의 S13 2단계) */
export function defaultSelection(items: BatchItem[], recent: Record<string, LookupResult>): Set<string> {
  return new Set(items.filter((i) => !recent[i.key]).map((i) => i.key));
}

// ── 진행 모으기 ───────────────────────────────────────────

export interface BatchRow {
  agentId: string;
  placeName: string;
  state: AgentState;
  /** 마지막 진행 알림 */
  line: string | null;
  result: LookupResult | null;
  /** 이 AI에 온 오류 이벤트의 말 */
  error: string | null;
}

export interface BatchState {
  /** 처음 본 차례 */
  rows: BatchRow[];
  /** 보낸 항목 수 */
  total: number;
  finished: boolean;
  /** 연결이 끊겼을 때, 요청 전체가 실패했을 때의 말 */
  message: string | null;
  /** 이번 연결로 받은 걸음(지켜보기). 정리하기 뒤 비운다 */
  steps: TrailStep[];
}

/** 화면이 스스로 넣는 일: 모두 멈추기(연결 끊기), 연결이 끊김, 정리하기 */
export type BatchAction = StreamEvent | { type: 'aborted' } | { type: 'closed' } | { type: 'cleared' };

export const initBatch = (total: number): BatchState => ({ rows: [], total, finished: false, message: null, steps: [] });

const ENDED: readonly AgentState[] = ['done', 'stopped', 'failed'];
const isEnded = (s: AgentState) => ENDED.includes(s);

function upsert(state: BatchState, agentId: string, placeName: string, fn: (row: BatchRow) => BatchRow): BatchState {
  const at = state.rows.findIndex((r) => r.agentId === agentId);
  const row = at === -1 ? { agentId, placeName, state: 'queued' as AgentState, line: null, result: null, error: null } : state.rows[at]!;
  const next = fn(row);
  const rows = at === -1 ? [...state.rows, next] : state.rows.map((r, i) => (i === at ? next : r));
  return { ...state, rows };
}

const stopRest = (rows: BatchRow[]): BatchRow[] => rows.map((r) => (isEnded(r.state) ? r : { ...r, state: 'stopped' }));

export function reduceBatch(state: BatchState, action: BatchAction): BatchState {
  switch (action.type) {
    case 'agent':
      return upsert(state, action.agentId, action.placeName, (r) => ({ ...r, placeName: action.placeName, state: action.state }));
    case 'progress': {
      const at = state.rows.find((r) => r.agentId === action.event.agentId);
      return upsert(state, action.event.agentId, at?.placeName ?? '', (r) => ({ ...r, line: action.event.label }));
    }
    case 'result':
      return upsert(state, action.agentId, action.result.request.place.name, (r) => ({ ...r, result: action.result }));
    case 'step':
      return { ...state, steps: [...state.steps, action.step] };
    case 'error':
      if (!action.agentId) return { ...state, message: action.message };
      return upsert(state, action.agentId, '', (r) => ({ ...r, error: action.message }));
    case 'batch-done':
      return { ...state, finished: true };
    case 'aborted':
      return { ...state, rows: stopRest(state.rows), finished: true };
    case 'closed':
      return { ...state, rows: stopRest(state.rows), finished: true, message: '연결이 끊겼습니다' };
    case 'cleared':
      return { ...state, steps: [] };
    default:
      return state;
  }
}

/** 줄 하나에 보일 말과 누를 수 있는 것 */
export function rowStatus(row: BatchRow): { text: string; canOpen: boolean; canStop: boolean; conflict: boolean } {
  const conflict = (row.result?.conflicts.length ?? 0) > 0;
  const base = { canOpen: false, canStop: false, conflict };
  if (row.state === 'queued') return { ...base, text: '기다리는 중', canStop: true };
  if (row.state === 'running') return { ...base, text: row.line ?? '알아보는 중', canStop: true };
  if (row.state === 'stopped') return { ...base, text: '멈췄습니다', canOpen: row.result !== null };
  if (row.result?.endedBy === 'refused') return { ...base, text: '이 장소는 AI가 알아보지 못했습니다', canOpen: true };
  if (row.result && hasFindings(row.result)) return { ...base, text: '끝남 · 결과 보기', canOpen: true };
  return { ...base, text: '찾은 것이 없습니다', canOpen: row.result !== null };
}

export function batchCounts(state: BatchState): { finished: number; total: number } {
  return { finished: state.rows.filter((r) => isEnded(r.state)).length, total: Math.max(state.total, state.rows.length) };
}

/** 다 끝난 뒤 한 줄(03의 S13 6단계) */
export function batchSummary(state: BatchState): string {
  const { total } = batchCounts(state);
  const found = state.rows.filter((r) => r.result && hasFindings(r.result)).length;
  const head = `${total}곳 중 ${found}곳 결과가 나왔습니다.`;
  return found < total ? `${head} ${total - found}곳은 찾은 것이 없습니다.` : head;
}

/** 서버에서 받은 걸음과 이번 연결로 받은 걸음을 합친다. 그 AI의 것만, seq 차례 */
export function mergeSteps(server: TrailStep[], live: TrailStep[], agentId: string): TrailStep[] {
  const bySeq = new Map<number, TrailStep>();
  for (const s of [...server, ...live]) if (s.agentId === agentId) bySeq.set(s.seq, s);
  return [...bySeq.values()].sort((a, b) => a.seq - b.seq);
}
