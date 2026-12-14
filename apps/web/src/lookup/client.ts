// 서버(apps/api)를 부르는 곳(04의 3절). 화면은 이 파일로만 서버와 말한다.
// 알아보기는 SSE지만 EventSource를 쓰지 않는다. 암호 머리글을 붙일 수 없어서다.
// 그래서 fetch의 본문 스트림을 직접 읽어 이벤트로 나눈다.
import type { LookupBatchRequest, LookupErrorCode, Space, StreamEvent, TrailStep } from '@needed/lookup';

export const INVITE_HEADER = 'X-Needed-Invite';

/** 서버 주소(빌드 변수 VITE_LOOKUP_API). 없으면 null이고, 화면은 알아보기 버튼을 숨긴다 */
export function lookupApiBase(): string | null {
  const raw = (import.meta.env.VITE_LOOKUP_API as string | undefined)?.trim();
  return raw ? raw : null;
}

/** 서버 오류 이름에 화면이 따로 아는 둘을 더했다. not_found: 없는 것, unreachable: 서버에 닿지 않음 */
export type ClientErrorCode = LookupErrorCode | 'not_found' | 'unreachable';

export class LookupClientError extends Error {
  constructor(
    readonly code: ClientErrorCode,
    message: string,
    readonly status: number | null = null,
  ) {
    super(message);
    this.name = 'LookupClientError';
  }
}

export interface ClientOptions {
  invite: string;
  /** 서버 주소. 없으면 VITE_LOOKUP_API */
  base?: string;
  fetch?: typeof fetch;
  signal?: AbortSignal;
}

const pathJoin = (base: string, path: string) => `${base.replace(/\/+$/, '')}${path}`;

/** 머리글에는 보이는 ASCII 글자만 넣을 수 있다. 서버 암호도 그 글자로 정한다 */
const HEADER_SAFE = /^[\x20-\x7e]+$/;

function prepare(path: string, opts: ClientOptions, init: RequestInit = {}): { url: string; init: RequestInit; fetchFn: typeof fetch } {
  const base = opts.base ?? lookupApiBase();
  if (base === null) throw new LookupClientError('unreachable', '서버 주소가 없습니다');
  if (!HEADER_SAFE.test(opts.invite)) throw new LookupClientError('bad_invite', '초대 암호가 맞지 않습니다');
  const headers = new Headers(init.headers);
  headers.set(INVITE_HEADER, opts.invite);
  const fetchFn = opts.fetch ?? globalThis.fetch.bind(globalThis);
  return { url: pathJoin(base, path), init: { ...init, headers, signal: opts.signal, cache: 'no-store' }, fetchFn };
}

const isAbort = (e: unknown, signal?: AbortSignal) =>
  signal?.aborted === true || (e instanceof Error && e.name === 'AbortError');

/** 오류 응답을 LookupClientError로. 본문이 JSON이 아니어도 상태 코드로 정한다 */
async function errorFrom(res: Response): Promise<LookupClientError> {
  let code: ClientErrorCode | null = null;
  let message = '';
  try {
    const body = (await res.json()) as { error?: { code?: unknown; message?: unknown } };
    if (typeof body.error?.code === 'string') code = body.error.code as ClientErrorCode;
    if (typeof body.error?.message === 'string') message = body.error.message;
  } catch {
    // 본문이 JSON이 아니다(프록시 오류 페이지 등)
  }
  if (res.status === 401 || res.status === 429) code = 'bad_invite';
  // 개발 서버 프록시는 서버에 닿지 못하면 502·504를 낸다
  if (res.status === 502 || res.status === 504) code = 'unreachable';
  return new LookupClientError(code ?? (res.status === 503 ? 'no_ai' : 'internal'), message || `서버 응답 ${res.status}`, res.status);
}

/** 요청 하나. 닿지 않으면 unreachable, 끊으면 AbortError를 그대로 던진다 */
async function send(path: string, opts: ClientOptions, init: RequestInit = {}): Promise<Response> {
  const { url, init: full, fetchFn } = prepare(path, opts, init);
  let res: Response;
  try {
    res = await fetchFn(url, full);
  } catch (e) {
    if (isAbort(e, opts.signal)) throw e;
    throw new LookupClientError('unreachable', '서버에 닿지 않습니다');
  }
  if (!res.ok) throw await errorFrom(res);
  return res;
}

// ── SSE 나누기 ────────────────────────────────────────────

export interface SseState {
  /** 아직 줄바꿈을 받지 못한 글 */
  buffer: string;
  data: string[];
}

export const newSseState = (): SseState => ({ buffer: '', data: [] });

function toEvent(data: string[]): StreamEvent | null {
  if (data.length === 0) return null;
  try {
    const value = JSON.parse(data.join('\n')) as unknown;
    if (typeof value === 'object' && value !== null && typeof (value as { type?: unknown }).type === 'string') {
      return value as StreamEvent;
    }
  } catch {
    // JSON이 아니면 버린다
  }
  return null;
}

/**
 * 받은 조각을 이벤트로 나눈다. 조각은 줄이나 글자 중간에서 잘려 와도 된다.
 * 이벤트 이름은 data 안의 type과 같으니 data만 본다. 주석 줄(:)과 모르는 줄은 버린다.
 */
export function parseSse(chunk: string, state: SseState): StreamEvent[] {
  state.buffer += chunk;
  const out: StreamEvent[] = [];
  let nl: number;
  while ((nl = state.buffer.search(/\r\n|\n|\r/)) !== -1) {
    // \r 뒤에 \n이 아직 안 왔을 수 있다. 버퍼 끝의 \r은 다음 조각을 기다린다
    if (state.buffer[nl] === '\r' && nl === state.buffer.length - 1) break;
    const line = state.buffer.slice(0, nl);
    const width = state.buffer.startsWith('\r\n', nl) ? 2 : 1;
    state.buffer = state.buffer.slice(nl + width);
    if (line === '') {
      const event = toEvent(state.data);
      state.data = [];
      if (event) out.push(event);
    } else if (line.startsWith('data:')) {
      state.data.push(line.slice(5).replace(/^ /, ''));
    }
  }
  return out;
}

// ── 알아보기 ──────────────────────────────────────────────

/** done: batch-done까지 받음. aborted: 화면이 끊음. closed: 그 전에 연결이 끊김(03의 S11) */
export type LookupEnd = 'done' | 'aborted' | 'closed';

/**
 * 알아보기를 보내고 흘러오는 이벤트를 onEvent로 넘긴다.
 * 서버가 요청을 받지 않으면(암호, 서버 없음 등) LookupClientError를 던진다.
 * 끊기는 signal로 한다. 서버는 연결 닫힘을 보고 모든 AI를 멈춘다.
 */
export async function startLookup(
  batch: LookupBatchRequest,
  opts: ClientOptions & { onEvent: (event: StreamEvent) => void },
): Promise<LookupEnd> {
  let res: Response;
  try {
    res = await send('/api/lookups', opts, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
      body: JSON.stringify(batch),
    });
  } catch (e) {
    if (isAbort(e, opts.signal)) return 'aborted';
    throw e;
  }
  if (!res.body) return 'closed';

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const state = newSseState();
  let done = false;
  const onAbort = () => void reader.cancel().catch(() => {});
  opts.signal?.addEventListener('abort', onAbort);
  try {
    for (;;) {
      if (opts.signal?.aborted) return 'aborted';
      const { value, done: ended } = await reader.read();
      if (opts.signal?.aborted) return 'aborted';
      const text = ended ? decoder.decode() : decoder.decode(value, { stream: true });
      for (const event of parseSse(ended ? `${text}\n\n` : text, state)) {
        if (event.type === 'batch-done') done = true;
        opts.onEvent(event);
        if (opts.signal?.aborted) return 'aborted';
      }
      if (ended) return done ? 'done' : 'closed';
    }
  } catch (e) {
    if (isAbort(e, opts.signal)) return 'aborted';
    return done ? 'done' : 'closed';
  } finally {
    opts.signal?.removeEventListener('abort', onAbort);
  }
}

// ── 여행 묶음 ─────────────────────────────────────────────

const spacePath = (spaceId: string) => `/api/spaces/${encodeURIComponent(spaceId)}`;

/** 그 묶음의 장소별 최근 결과와 AI 목록. 아직 아무것도 없으면 null */
export async function getSpace(spaceId: string, opts: ClientOptions): Promise<Space | null> {
  try {
    return (await (await send(spacePath(spaceId), opts)).json()) as Space;
  } catch (e) {
    if (e instanceof LookupClientError && e.code === 'not_found') return null;
    throw e;
  }
}

export async function getTrail(spaceId: string, agentId: string, opts: ClientOptions): Promise<TrailStep[]> {
  const res = await send(`${spacePath(spaceId)}/agents/${encodeURIComponent(agentId)}/trail`, opts);
  const body = (await res.json()) as { steps?: TrailStep[] };
  return Array.isArray(body.steps) ? body.steps : [];
}

/**
 * 작은 사진을 받아 blob: 주소로 돌려준다. 사진 주소에도 암호가 필요해 <img src>로 바로 못 연다.
 * 다 쓴 주소는 부르는 쪽이 URL.revokeObjectURL로 푼다.
 */
export async function getShotBlobUrl(
  spaceId: string,
  shotId: string,
  opts: ClientOptions & { createObjectURL?: (blob: Blob) => string },
): Promise<string> {
  const res = await send(`${spacePath(spaceId)}/shots/${encodeURIComponent(shotId)}`, opts);
  const blob = await res.blob();
  const typed = blob.type ? blob : new Blob([blob], { type: 'image/jpeg' });
  return opts.createObjectURL ? opts.createObjectURL(typed) : URL.createObjectURL(typed);
}

/** 정리하기. 일하는 AI가 있으면 busy */
export async function clearTrail(spaceId: string, opts: ClientOptions): Promise<void> {
  await send(`${spacePath(spaceId)}/trail`, opts, { method: 'DELETE' });
}

/** AI 하나 멈추기. 이미 끝났으면 false */
export async function stopAgent(spaceId: string, agentId: string, opts: ClientOptions): Promise<boolean> {
  const res = await send(`${spacePath(spaceId)}/agents/${encodeURIComponent(agentId)}/stop`, opts, { method: 'POST' });
  const body = (await res.json()) as { stopped?: unknown };
  return body.stopped === true;
}
