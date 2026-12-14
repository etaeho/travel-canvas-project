// 05-final-design.md 2절의 데이터 모델을 그대로 옮겼다. 화면과 서버가 같이 쓴다.

import type { Category, Place } from '@needed/core';

/** packages/core의 확인 상태와 같다. 새 이름을 만들지 않는다. */
export type FieldStatus = Place['verification']['status']; // 'verified' | 'partial' | 'unverified'

export type LookupTask = 'place' | 'route' | 'reviews' | 'booking';

export interface LookupRequest {
  /** data/에 있는 장소면 그 번호. 없으면 null */
  placeId: string | null;
  place: {
    name: string;
    category: Category;
    city: string;          // 예: '경주'
    address: string | null;
    lat: number | null;
    lng: number | null;
  };
  /** 'YYYY-MM-DD'. 여행 날짜 */
  date: string;
  /** 그날 바로 앞 장소. 없으면 null → route 일을 하지 않는다 */
  from: { name: string; lat: number | null; lng: number | null; mode: 'walk' | 'car' } | null;
  /** 비우면 서버가 종류로 정한다(tasksFor) */
  tasks?: LookupTask[];
  /** true면 짧은 보관을 쓰지 않는다 */
  fresh?: boolean;
}

/** 화면이 보내는 요청. 장소 하나도 일정 전체도 이것 하나로 */
export interface LookupBatchRequest {
  /** 여행 묶음 번호. 화면이 여행마다 만든 UUID */
  spaceId: string;
  items: LookupRequest[];   // 1개 이상, 최대 30개
}

/** 여행 묶음. 서버 메모리에만 있다 */
export interface Space {
  spaceId: string;
  agents: AgentInfo[];
  /** 장소 열쇠(placeId 또는 이름|날짜)별 최근 결과 */
  latest: Record<string, LookupResult>;
  lastUsedAt: string;
}

export type AgentState = 'queued' | 'running' | 'done' | 'stopped' | 'failed';

/** AI 하나 = 장소 하나 = 브라우저 문맥 하나 */
export interface AgentInfo {
  agentId: string;
  batchId: string;
  placeName: string;
  placeId: string | null;
  state: AgentState;
  startedAt: string | null;
  finishedAt: string | null;
}

/** AI 작업 화면의 걸음 하나 */
export interface TrailStep {
  agentId: string;
  seq: number;
  at: string;
  /** 동작 이름. 예: 'navigate', 'read_page', 'left_click', 'type' */
  action: string;
  /** 사람이 읽는 말. 예: '장소 정보 읽기', '막음: 로그인 페이지' */
  label: string;
  url: string | null;
  siteLabel: string | null;
  outcome: 'done' | 'denied' | 'blocked' | 'error';
  /** 검색어만. 그 밖의 입력은 남기지 않는다 */
  typedQuery?: string;
  /** 작은 사진 번호. 거부된 걸음, 지운 사진은 null */
  shotId: string | null;
}

/** 값 하나와 그 근거 */
export interface FieldValue<T> {
  value: T | null;
  status: FieldStatus;
  /** 이번 알아보기에서 실제로 연 페이지 주소 */
  sourceUrl: string | null;
  /** 그 페이지에서 그대로 옮긴 짧은 문구. 200자 이하 */
  quote: string | null;
  /** ISO 8601, 한국 시간 */
  checkedAt: string | null;
  /** 같은 값을 받쳐 주는 다른 출처. 후기 요지처럼 여러 곳일 때 */
  more?: { sourceUrl: string; quote: string; checkedAt: string }[];
  /** 출처끼리 값이 다를 때 다른 값들. 있으면 status는 'partial' 이하 */
  disagreeing?: FieldValue<T>[];
}

export type Hours = NonNullable<Place['hours']>;          // core와 같은 모양
export interface HoursValue { hours: Hours; text: string } // text: '09:00~22:00'

export interface TravelValue { minutes: number; meters: number | null; mode: 'walk' | 'car'; source: 'kakao-mobility' | 'browser' | 'estimate' }

export type BookingKind = 'required' | 'available' | 'walk-in';

export interface LookupResult {
  lookupId: string;
  spaceId: string;
  agentId: string;
  request: LookupRequest;
  tasks: LookupTask[];
  fields: {
    name?: FieldValue<string>;
    address?: FieldValue<string>;
    hours?: FieldValue<HoursValue>;
    closedDays?: FieldValue<number[]>;   // 0=일..6=토, core와 같다
    parking?: FieldValue<string>;
    travel?: FieldValue<TravelValue>;
    reviewSummary?: FieldValue<string>;
    waiting?: FieldValue<string> | 'not-applicable';
    booking?: FieldValue<{ kind: BookingKind; url: string | null }>;
  };
  /** 사람이 읽는 짧은 말. 예: '오늘 혼잡도' */
  notFound: string[];
  blockedHosts: { host: string; label: string; reason: BlockReason }[];
  /** data/의 값과 다른 줄. placeId가 있을 때만 */
  conflicts: Conflict[];
  endedBy: EndReason;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  /** 짧은 보관에서 꺼낸 결과면 true */
  fromCache: boolean;
}

export interface Conflict {
  field: 'hours' | 'closedDays' | 'address';
  ours: { value: unknown; status: FieldStatus; sources: string[] };
  found: FieldValue<unknown>;
}

export type BlockReason = 'http-status' | 'captcha' | 'login-wall' | 'rate-limit';
export type EndReason = 'reported' | 'time-limit' | 'action-limit' | 'cancelled' | 'all-blocked' | 'refused' | 'error';

export type ProgressEvent =
  | { agentId: string; kind: 'site'; label: string; host: string }
  | { agentId: string; kind: 'blocked'; label: string; host: string }
  | { agentId: string; kind: 'task-done'; label: string };

/** SSE로 흘려보내는 것 전부. 04의 3-2절 */
export type StreamEvent =
  | { type: 'agent'; agentId: string; placeName: string; state: AgentState }
  | { type: 'started'; agentId: string; lookupId: string; deadlineAt: string }
  | { type: 'progress'; event: ProgressEvent }
  | { type: 'step'; step: TrailStep }
  | { type: 'result'; agentId: string; result: LookupResult }
  | { type: 'error'; agentId?: string; code: LookupErrorCode; message: string }
  | { type: 'batch-done'; done: number; failed: number; stopped: number };

export type LookupErrorCode = 'bad_invite' | 'bad_request' | 'no_ai' | 'busy' | 'refused' | 'internal';

/** Claude가 report_findings로 내는 것. 서버가 검사한 뒤 LookupResult로 바꾼다 */
export interface AgentReport {
  findings: {
    field: keyof LookupResult['fields'];
    value: unknown;
    sourceUrl: string;
    quote: string;
  }[];
  notFound: string[];
}

/** 기록 한 줄. 04의 10절 */
export interface RunLog {
  lookupId: string;
  spaceId: string;
  batchId: string;
  agentId: string;
  /** 줄 서서 기다린 밀리초. durationMs에 넣지 않는다 */
  queuedMs: number;
  placeId: string | null;
  placeName: string;
  tasks: LookupTask[];
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  endedBy: EndReason;
  claude: { calls: number; inputTokens: number; outputTokens: number; models: string[]; refusals: number };
  costUsd: number | null;
  browser: { actions: number; denied: { action: string; reason: string }[]; pagesByHost: Record<string, number> };
  blockedHosts: string[];
  droppedFindings: number;   // 근거 검사에서 떨어진 값 수
  fromCache: boolean;
}

/** 서버가 직접 연 페이지 하나. 근거 검사의 기준이다(05의 4-4절) */
export interface PageRecord {
  url: string;
  /** 서버가 읽은 보이는 글(innerText). 숨긴 글은 들어가지 않는다 */
  text: string;
  /** ISO 8601, 한국 시간 */
  fetchedAt: string;
  /** isSponsored(text)의 결과. 참이면 근거로 쓰지 않는다 */
  sponsored: boolean;
}
