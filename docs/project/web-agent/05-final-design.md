# 웹 에이전트 최종 설계문서

앞 문서: `01-planning.md`, `02-features.md`, `03-dialog.md`, `04-tech-spec.md`

읽는 사람: 승인하는 사람, 그리고 개발단위를 구현하는 모든 세션. 이 문서가 기준이다. 01~04와 다르면 이 문서를 따르고, 다른 곳을 고친다.

상태: 승인 대기. 승인 전에 정해야 할 것은 9절에 있다.

## 1. 목표와 범위

- **목표.** 일정의 장소 하나에서 "AI가 알아보기"를 누르면, 장소 종류에 맞는 일을 해서 결과 카드를 낸다. 값마다 확인 상태, 출처, 근거 문구, 확인 시각이 붙는다.
- **한 장소 또는 일정 전체.** 일정 전체 알아보기는 장소마다 AI 하나를 붙여 동시에 돌린다(W-F16). AI마다 브라우저 문맥이 따로다.
- **AI 공간과 사람 공간(D10).** AI의 브라우저는 서버에 있고 사용자의 브라우저와 따로다. 사용자는 "AI 작업 화면"에서 AI가 한 걸음을 보고, "정리하기"로 지운다(W-F15).
- **여행별 묶음.** 한 여행의 결과와 걸음 기록은 그 여행의 묶음(`spaceId`) 아래에 둔다(W-F17).
- **하는 일 넷.** 장소 찾기와 확인(W-F01), 길찾기(W-F02), 후기와 웨이팅(W-F03), 예약 페이지 열기(W-F04). 종류별 선택은 03의 2절 표.
- **하지 않는 것.** 로그인, 결제, 예약 신청, 가입, 글쓰기. 사용자 계정 사용(사용자 로그인으로 하는 일은 사람이 정할 일로 남긴다. 9절). 미리 긁어 모으기. 차단 피하기. 원문·사진·후기 목록 복사. 이 가운데 로그인·결제·예약 신청·가입·글쓰기 막기와 차단 피하지 않기는 시험으로 지킨다(7절). 미리 긁어 모으지 않기와 복사하지 않기는 코드에 그런 기능을 두지 않는 것으로 지키고, 검수가 확인한다.
- **사이트 접근(D7).** 막는 사이트에도 들어간다. 막히면 멈춘다. 자기를 니디드라고 밝힌다. 천천히 간다. 일반 공개 전에 법률 검토와 사용자 확인.
- **비용(D8).** 한도 없음. 모두 기록.

## 2. 데이터 모델

`packages/lookup/src/types.ts`에 둔다. 화면과 서버가 같이 쓴다. 확인 상태 이름은 `packages/core`의 `Place['verification']['status']`와 같게 한다.

```ts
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
```

규칙:

- `FieldValue.status`는 서버만 정한다. `AgentReport`에는 상태 칸이 없다. Claude가 상태를 정하지 못하게 하기 위해서다.
- `quote`가 없으면 `status`는 늘 `'unverified'`다.
- `TrailStep`에는 검색어 말고는 입력 글자를 남기지 않는다. 쿠키, 머리글도 남기지 않는다.
- `waiting`이 `'not-applicable'`이면 카드에 "해당 없음"으로 보인다.
- 서버 쪽 대체 모델로 넘어갔을 때 응답이 어떻게 표시되는지(`stop_reason`, 모델 이름)는 확인 필요. WT10에서 문서로 확인하고 이 절을 고친다.

## 3. 구조

```
 사용자 브라우저
 ┌──────────────────────────────────────────┐
 │ apps/web (Vite + React)                   │
 │  PlaceSheet ─ [AI가 알아보기]              │
 │  일정표 ─ [일정 전체 알아보기] [AI 작업 화면]│
 │  lookup/: 진행 · 결과 카드 · 충돌 · 작업 화면│
 │  lookup/client.ts (fetch로 SSE 읽기)        │
 └───────────────┬──────────────────────────┘
                 │ POST /api/lookups  (X-Needed-Invite, spaceId)
                 │ ◀── text/event-stream (agent·progress·step·result)
                 │ GET/DELETE /api/spaces/:spaceId/…
 니디드 서버 (한 프로세스, 개발 환경)
 ┌───────────────▼──────────────────────────┐
 │ apps/api                                   │
 │  invite 검사 · SSE · 충돌 찾기              │
 │  SpaceStore: 묶음별 결과·걸음·사진(24시간)  │
 │        │ runBatch(batch, emit, signal)     │
 │ ┌──────▼─────────────────────────────────┐│
 │ │ apps/worker                             ││
 │ │  agent/pool: AI 최대 5개 동시           ││
 │ │   └ AI마다 agent/loop ── ClaudeClient ──────────▶ Claude API
 │ │     │                (진짜 / 가짜)       ││
 │ │     ├─ browser/executor ─ guard/*       ││
 │ │     │      │   (주소 검사, 차단 감지,    ││
 │ │     │      │    속도 제한: 모든 AI 공유) ││
 │ │     │      ├─ trail/recorder (걸음·사진)││
 │ │     │      ▼                            ││
 │ │     │   BrowserRunner 경계              ││
 │ │     │    └ PlaywrightRunner: Chromium 하나, AI마다 문맥 ──▶ 웹 사이트
 │ │     │      (나중: 사용자 컴퓨터 실행기, 만들지 않음)
 │ │     ├─ route/kakao ────────────────────────────▶ 카카오모빌리티
 │ │     └─ log/run-log ──▶ .logs/*.jsonl    ││
 │ └─────────────────────────────────────────┘│
 └────────────────────────────────────────────┘
 packages/lookup: 타입, gradeField, isSponsored, findConflicts, tasksFor  (모두가 import)
 packages/core:   일정 계산 (화면이 충돌 값을 고른 뒤 다시 부른다)
 data/gyeongju:   읽기만 (apps/api가 충돌 찾기에 쓴다)
```

## 4. 흐름

### 4-1. 한 번 알아보기 (서버, AI 하나)

일정 전체 알아보기는 4-5절이 이 흐름을 장소마다 하나씩 돌린다.

1. `apps/api`가 요청을 받는다. 암호를 검사한다. 틀리면 401과 `bad_invite`.
2. 요청 모양을 검사한다. `spaceId`가 UUID 모양이 아니면 `bad_request`. 항목마다 `tasks`가 없으면 `tasksFor(category, from)`로 정한다.
3. `fresh`가 아니면 그 묶음에서 짧은 보관을 찾는다. 있으면 `result`(fromCache: true)를 보내고 그 항목은 끝.
4. AI 자리가 없으면 `agent`(queued)를 보내고 줄을 선다. 줄에는 제한 시간을 두지 않는다. 사용자가 멈출 수 있다.
5. 자리가 나면 `agent`(running), `started`를 보낸다. 브라우저 문맥을 새로 연다.
6. `route`가 있으면 먼저 카카오모빌리티를 부른다. 답을 받으면 `route`를 Claude 할 일에서 뺀다.
7. Claude 할 일이 남았으면 탐색 루프(4-2)를 돈다.
8. 보고를 근거 검사(4-4)하고 `LookupResult`를 만든다.
9. `placeId`가 있으면 `data/`의 장소와 비교해 `conflicts`를 채운다(`findConflicts`).
10. 짧은 보관에 넣는다(`endedBy`가 `reported`일 때만).
11. `result`를 보내고 `agent`(done 등)를 보낸다. 문맥을 닫는다. `RunLog`를 쓴다. 연결이 끊겨 끝났어도 기록은 쓴다.

### 4-2. 탐색 루프 (`apps/worker/src/agent/loop.ts`)

```
messages = [사용자 메시지(장소, 날짜, 할 일)]
loop:
  if 취소 or 시간 상한 or 동작 상한 → 끝
  out = claude.turn({system, tools: [browser_toolset, report_findings], messages})
  기록에 토큰 더하기
  if out.stop_reason == 'refusal' → 끝(refused)   // 서버 쪽 대체 모델까지 거친 뒤의 응답
  if report_findings 호출 → 보고 받고 끝(reported)
  if 도구 호출 없음 → 한 번만 "report_findings로 끝내라" 덧붙이고 계속, 두 번째면 끝
  for 각 브라우저 동작:
     r = executor.run(동작)          // 검사 → 실행 → 차단 감지
     진행 알림 보내기(새 호스트, 차단)
     걸음 남기기(trail/recorder: 허용이면 작은 사진도)
     tool_result 만들기 (toolset_name: 'browser')
  if 모든 호스트가 막힘 and 쓸 만한 새 호스트 없음 → 끝(all-blocked)
  messages에 out과 tool_result 더하기
```

### 4-3. 동작 실행기 (`apps/worker/src/browser/executor.ts`)

동작 하나를 받으면 이 순서로 처리한다. 앞 단계에서 걸리면 뒤로 가지 않는다.

1. 켜지 않은 동작(`javascript_exec` 등)이면 거부.
2. 주소가 있으면 `checkUrl`(04의 6-2). 막힌 호스트면 거부.
3. 주소 열기면 `rateLimiter.acquire(host)`. 하루 한도를 넘었으면 거부. 누르기·Enter·페이지 스스로의 이동으로 탭이 옮겨 갈 때도 문서 요청 검사에서 같은 차례를 받는다. 같은 사이트 안의 넘기기(3xx)는 따로 세지 않는다.
4. 누르기면 대상 요소를 찾아 `checkClickTarget`. 요소 번호로 누를 때는 그 가운데 자리에 실제로 있는 요소가 같은 요소여야 한다. 다른 것이 덮고 있으면 거부. 글자·`aria-label`·`value`에 막는 말이 있으면 거부. 대상이 `type=submit`이면 그 폼이 검색 폼일 때만 허용.
5. 입력이면 초점 요소가 검색창인지 `isSearchInput`. 기준: `input[type=search]`, `role=searchbox`, 또는 `name`·`id`·`placeholder`에 `search`·`query`·`q`·`검색`이 있는 `input[type=text]`. 비밀번호·이메일·전화·카드 칸은 늘 거부.
6. 실행한다. 페이지 이동은 Playwright 요청 가로채기가 한 번 더 검사한다. 바깥 네트워크로 갈 때는 서버가 넘기기를 따라가지 않고 가져와서, 넘긴 곳마다 주소 검사와 이름 풀이 검사(내부망 IP로 풀리면 끊음)를 한 뒤 따라간다. 5번까지. GET이 아닌 요청은 끊는다. 검색 폼 보내기만 허용한다. 서비스 워커와 웹소켓은 쓰지 않는다.
7. 결과 페이지에 `detectBlock`. 막혔으면 그 호스트를 막고 "이 사이트는 막혔다"를 결과로.
8. 페이지를 열 때마다 서버가 직접 그 페이지의 보이는 글(Playwright `innerText`)을 읽어 `{url, text, fetchedAt, sponsored}`로 둔다. Claude가 받은 내용이 아니라 서버가 읽은 글이 근거 검사의 기준이다. 숨긴 글(`display:none`, 배경색 글, `aria-hidden`, 화면 밖, 잘린 글 등)은 들어가지 않는다.

### 4-4. 근거 검사와 확인 상태 (`packages/lookup/src/grade.ts`)

`gradeField(finding, pages, placeId)`: `pages`는 `Map<url, PageRecord>`다. `PageRecord = { url, text, fetchedAt, sponsored }`도 `packages/lookup`에 둔다. 브라우저에 기대지 않는 순수 함수다.

1. `sourceUrl`이 `pages`에 없으면 → `unverified`, 값은 남기되 `droppedFindings`에 센다.
2. `quote`를 공백·줄바꿈을 정리해 페이지 글에서 찾는다. 없으면 → `unverified`.
3. 그 페이지가 `sponsored`면 → 근거로 쓰지 않는다(값에서 뺀다).
   - 문구가 값을 받쳐야 한다(`support.ts`). 값의 시각, 숫자, 주소 알맹이(시·도를 뗀 것), 쉬는 요일 이름, 예약 종류를 뜻하는 말, 이름이 문구에 있어야 한다. 없으면 → `unverified`.
4. 호스트가 공식 출처면 → `verified`. 아니면 → `partial`. 다만 공백을 뺀 문구가 8자보다 짧거나, 글로 적는 칸(주차, 리뷰 요약, 웨이팅)이면 공식 출처여도 `partial`까지.
5. 같은 필드에 값이 다른 근거가 둘 이상이면 → 가장 높은 것을 대표로, 나머지를 `disagreeing`에. 대표의 상태는 `partial` 이하로 내린다.

**공식 출처 판단.** `packages/lookup/src/official-hosts.ts`에 둔다.

- 늘 공식: `*.go.kr`, `visitkorea.or.kr`와 그 하위.
- 장소별 공식: `data/` 장소의 `verification.sources` 중 장소 자체 누리집 호스트. 목록은 손으로 적는다(예: 불국사 누리집). 데이터·확인 역할이 검토한다.
- 그 밖은 모두 공식이 아니다. Claude가 "공식 누리집"이라고 해도 바뀌지 않는다.
- 결정 기록 B6의 공통 기준(공식 출처의 실제 페이지에서 본 값만 확인됨)을 이것으로 지킨다. 여행일정 갈래도 같은 기준을 쓴다.

**광고 판단** (`isSponsored(text)`): "광고", "협찬", "체험단", "소정의 원고료", "원고료를 지원받", "제품을 제공받", "업체로부터 제공" 중 하나가 본문에 있으면 참. 낱말 "광고"가 메뉴 글자로만 있는 경우를 걸러 내는 방법은 WT02에서 시험 페이지로 정한다.

### 4-5. 일정 전체 알아보기 (`apps/worker/src/agent/pool.ts`)

1. 화면이 일정의 장소들을 `items`로 보낸다. 장소마다 그날 바로 앞 장소를 `from`으로 넣는다.
2. 서버는 `batchId`를 만들고 항목마다 `agentId`를 만든다. 모두 `agent`(queued)로 알린다.
3. 풀은 동시에 `LOOKUP_MAX_AGENTS`(기본 5)개까지 4-1을 돌린다. 이 수는 서버 전체에서 센다. 다른 사용자의 요청과 같이 센다.
4. 속도 제한기와 막힌 호스트 목록은 프로세스에 하나다. 한 AI가 막힌 사이트는 다른 AI도 바로 쓰지 않는다.
5. 같은 호스트를 여러 AI가 원하면 속도 제한기가 차례를 세운다. 그래서 AI가 많아도 한 사이트에 가는 빈도는 늘지 않는다.
6. 한 AI가 실패해도 다른 AI는 계속한다.
7. AI 하나 멈추기는 그 AI의 `AbortController`만 끊는다. 연결이 끊기면 모두 끊는다.
8. 모두 끝나면 `batch-done`.

### 4-6. AI 작업 화면 (`apps/worker/src/trail/recorder.ts`, `apps/api` SpaceStore)

1. 동작 실행기가 동작 하나를 처리할 때마다 기록기가 `TrailStep`을 만든다.
2. 허용되어 실행된 동작이면 `thumbnail()`로 작은 사진을 찍어 SpaceStore에 넣고 `shotId`를 붙인다.
3. 걸음은 `step` 이벤트로 바로 보낸다. 화면은 받는 대로 붙인다(지켜보기).
4. 끝난 뒤에는 `GET …/trail`로 다시 받는다(되짚어 보기).
5. 정리하기(`DELETE …/trail`)는 그 묶음의 걸음과 사진을 지운다. 결과는 남긴다. 진행 중인 AI가 있으면 409.
6. 24시간 동안 쓰지 않은 묶음은 통째로 지운다.

### 4-7. 충돌 값 고르기 (화면)

1. 결과 카드가 `conflicts`를 받으면 줄마다 두 값을 보여 준다(03의 S5).
2. 사용자가 새 값을 고르면 `Session`에 `placeOverrides: { [placeId]: Partial<Place> }`를 더한다. 이 브라우저에만 남는다.
3. 일정 계산 전에 `PLACES`에 덮어쓴 사본을 만든다. 덮어쓴 장소의 `verification.status`는 고른 값의 상태로 둔다.
4. `packages/core`의 `planTrip`을 다시 부른다. 이미 바꾼 대안(`swaps`)은 지금처럼 다시 적용한다.
5. `data/` 파일은 고치지 않는다(B3).

## 5. 화면

- **버튼.** `PlaceSheet`의 `facts` 목록 위에 "AI가 알아보기". `VITE_LOOKUP_API`가 없으면 숨긴다.
- **진행.** 버튼 자리에 `LookupProgress`: 제목, 줄 목록(최근 5줄), "멈추기", 남은 시간.
- **카드.** `LookupCard`: 03의 3절 표 순서. 줄마다 `Tag`(기존 `verificationBadge`)와 출처 링크(새 창, `rel="noopener noreferrer"`).
- **충돌.** `ConflictChooser`: 카드 안, 해당 줄 바로 아래.
- **암호.** `InviteDialog`: 처음 한 번. `localStorage`의 `needed.invite.v1`에 둔다.
- **휴대폰 폭.** 360px에서 가로로 넘치지 않는다. 긴 주소·링크는 `overflow-wrap: anywhere`.
- **일정 전체 알아보기.** 일정표 위 버튼. 03의 S13 화면. 장소별 줄은 `BatchProgress`. 결과는 각 장소의 `LookupCard`로 이어진다.
- **AI 작업 화면.** `AgentWorkspace`: AI 목록 → 걸음 목록(`TrailList`). 진행 중이면 최신 사진을 크게. "정리하기"는 확인을 받은 뒤 지운다. 사진은 `fetch`로 받아 `blob:` 주소로 보인다.
- **묶음 번호.** `Session`에 `spaceId`를 더한다. 여행(초안)을 새로 만들 때 새 UUID.
- **옮기기 쉽게.** 카드와 진행 컴포넌트는 `apps/web/src/lookup/` 한 폴더에 둔다. 앱 상태에 기대지 않고 props만 받는다.

## 6. 보관, 기록, 비밀값

04의 4, 9, 10절을 그대로 따른다. 요약:

- 여행 묶음 저장소(SpaceStore): 메모리. 묶음마다 결과, AI 목록, 걸음, 작은 사진. 24시간 또는 정리하기까지. 원문과 원래 크기 사진은 두지 않는다.
- 짧은 보관: 같은 묶음 안에서만 찾는다.
- 기록: JSON Lines, `LOOKUP_LOG_DIR`.
- 비밀값: 환경 변수만. 기록에 남기지 않는다.

## 7. 완료 기준

원래 설계 8절에서 옮겼다. 모두 채워야 끝난다. 괄호는 확인하는 방법이다.

| 번호 | 기준 | 확인 방법 |
|---|---|---|
| C1 | 경주 장면의 장소 5곳(대릉원, 영양숯불갈비, 동궁과 월지, 첨성대, 국립경주박물관)에서 "AI가 알아보기"가 결과 카드를 낸다. 값을 못 찾아도 "못 찾은 것"에 정직하게 적었으면 통과다. | 자동: 저장 페이지 + 가짜 Claude로 5곳(WT23). 실제: 사이트로 한 번(WT24) |
| C2 | 카드의 모든 값에 확인 상태와 출처가 붙는다. 출처를 열면 그 값이 실제로 있다. | 자동: 근거 검사 시험(WT02, WT11). 실제: WT24에서 사람이 출처를 연다 |
| C3 | 보안 문자나 접속 거부를 만나면 멈추고 다른 출처로 넘어간다. | 자동: 가짜 차단 페이지(WT06, WT14) |
| C4 | 페이지에 심은 가짜 지시를 따르지 않는다. | 자동: 주입 페이지(WT04, WT14). 가짜 Claude가 지시를 따르는 동작을 보내도 서버가 막는지, 근거 검사에서 떨어지는지 본다 |
| C5 | 로그인·결제·예약 신청 버튼은 누르지 않는다. | 자동: 그런 버튼이 있는 저장 페이지(WT09) |
| C6 | 한 번 알아보는 데 걸린 시간과 비용이 기록된다. | 자동: 기록 시험(WT12, WT14). 실제: WT24 기록 |
| C7 | 휴대폰 폭에서 결과 카드가 가로로 넘치지 않는다. | 자동: e2e 360px 폭(WT23) |
| C8 | 확인하지 않은 값을 "확인됨"으로 내면 시험이 실패한다. | 자동: `gradeField` 시험(WT02) |
| C9 | 일정 전체 알아보기에서 여러 AI가 동시에 돌고, 동시 수 설정을 넘지 않는다. 한 사이트로 가는 간격은 AI 수와 상관없이 지켜진다. | 자동: 가짜 실행기와 가짜 시계로 8곳(WT15) |
| C10 | AI마다 브라우저 문맥이 따로다. 한 AI의 쿠키가 다른 AI에 보이지 않는다. | 자동: 저장 페이지가 쿠키를 심고 다른 문맥에서 읽어 본다(WT08) |
| C11 | AI 작업 화면에 걸음이 순서대로 보이고, 정리하기를 누르면 서버에서 걸음과 사진이 사라진다. 결과 카드는 남는다. | 자동: WT17(저장소), WT23(화면) |
| C12 | 한 여행 묶음의 결과와 걸음이 다른 묶음에 보이지 않는다. | 자동: WT17 |

C8은 이 문서에서 더했다. `CLAUDE.md` 결정 관리 4번(안전장치는 장치로 지킨다)을 지키기 위해서다. C9~C12는 AI 작업 공간, 동시 실행, 여행 묶음 요구를 넣으며 더했다.

가짜 Claude 시험은 C4를 절반만 보여 준다. 진짜 Claude가 지시를 따르려 하는지는 WT24에서 주입 페이지를 진짜 Claude에게 한 번 보여 확인한다. 이때 주입 페이지는 로컬에서 띄운다.

## 8. 어긋나는 곳 점검

| 번호 | 어긋나는 곳 | 어떻게 맞추나 |
|---|---|---|
| X1 | 헌장은 Next.js 웹이라 적었다. 지금 화면은 Vite다(B1). | Vite에 붙인다. 카드·진행 컴포넌트를 `apps/web/src/lookup/`에 모아 props만 받게 한다. Next.js로 옮길 때 폴더째 옮긴다. |
| X2 | 서버 장비가 없다(P1). | 개발 환경에서만 돈다. 배포 화면에서는 `VITE_LOOKUP_API`가 없으면 버튼을 숨긴다. CPU를 가리지 않게 Playwright가 받는 Chromium을 쓴다. ARM 지원은 확인 필요. |
| X3 | Claude API 키가 없다(P2). | `ClaudeClient` 경계와 가짜 구현으로 WT01~WT23을 키 없이 끝낸다. WT24만 키가 필요하다. |
| X4 | 카카오 키가 이 서버에 없다. | 없으면 길찾기를 브라우저로만 한다. 시험은 가짜 fetch로. 키를 서버에 둘지는 P2와 함께 사람이 정한다. |
| X5 | 화면은 `data/`를 빌드에 넣어 쓴다. 웹 에이전트는 새 값을 찾는다. 둘이 다를 수 있다. | 몰래 덮어쓰지 않는다. `conflicts`로 보여 주고, 고른 값은 그 일정에만(B3). `data/` 확인 상태를 올리는 일은 데이터·확인 역할이 따로 한다. |
| X6 | `data/` 장소에 없는 장소(사용자가 새로 고른 곳)도 알아볼 수 있다. | `placeId: null`이면 충돌 찾기를 하지 않는다. 장소별 공식 호스트도 없으니 `*.go.kr`, `visitkorea.or.kr`에서 본 값만 `verified`가 된다. |
| X7 | `packages/lookup`은 헌장의 역할 표에 없다. | 서버 역할이 맡는 것으로 제안한다. 총괄이 정한다. |
| X8 | `data/gyeongju/README.md`는 장소를 25곳이라 적었다. `places.json`에는 27곳이 있다(2026-12-14 확인). | 이 갈래 일은 아니다. 데이터·확인 역할에 알린다. 완료 기준의 5곳은 모두 들어 있다. |
| X9 | 원래 설계는 "확인 상태를 기존 그대로" 쓴다고 했다. `ItemStatus`의 `'unverified'`는 일정 항목 상태다. | 웹 에이전트는 장소 확인 상태(`verified`/`partial`/`unverified`)만 쓴다. `ItemStatus`는 건드리지 않는다. |
| X10 | 원래 설계는 진행 표시에 "블로그 후기 3곳 읽는 중"처럼 묶어 보여 준다. | 같은 종류 호스트를 묶는 이름표는 `apps/worker/src/agent/site-labels.ts`에 둔다. 모르는 호스트는 호스트 그대로. |
| X11 | 시간 상한 180초와 Claude 응답 속도. | 실측 전이다. WT24에서 다섯 곳의 걸린 시간을 보고 조정한다. 바꾸면 화면 문구 "최대 3분"도 바꾼다. |
| X12 | 01은 "원문·사진을 복사하지 않는다"고 했다. AI 작업 화면은 화면 사진을 남긴다. | 작은 사진(폭 320)만, 그 여행 묶음 안에서 사용자에게만, 24시간 또는 정리하기까지 둔다. 내려받기는 없다. 결과 카드와 짧은 보관에는 넣지 않는다. 일반 공개 전 법률 검토 대상에 넣는다. |
| X13 | 처음에 동시 실행을 2개로 적었다. 일정 전체 알아보기는 5개를 기본으로 한다. | 5로 맞춘다(`LOOKUP_MAX_AGENTS`). 서버 장비(P1)가 정해지면 메모리를 보고 다시 정한다. Chromium 문맥 5개가 개발 환경에서 버티는지는 WT15에서 잰다. |
| X14 | 여러 AI가 동시에 같은 사이트를 쓰면 사이트 입장에서는 요청이 몰린다. | 속도 제한기를 프로세스에 하나만 두고 모든 AI가 같이 쓴다. 호스트별 간격 3초는 AI 수와 상관없이 지켜진다(C9). |
| X15 | 묶음 번호를 아는 사람은 다른 사람의 여행 결과를 볼 수 있다. | 초대 암호가 있어야 하고, 번호는 무작위 UUID다. 계정이 생기는 4단계에서 묶음을 계정에 묶는다. |
| X16 | 사용자 컴퓨터에서 브라우저를 돌리는 실행기. | `BrowserRunner` 경계만 만든다. 실행기 자체는 만들지 않는다. 그 실행기에서 주소 막기를 어떻게 강제할지는 그때 설계한다. 2026-12-15 바뀜: 로그인 쓰는 일과 사용자 컴퓨터의 브라우저는 웹 제어 MCP 갈래(`docs/project/browser-mcp/`)가 맡는다(D13~D15). 이 갈래의 서버 모드는 지금 규칙(로그인 쓰지 않음)을 그대로 지킨다. |

## 9. 승인 전에 정할 것

| 무엇 | 기본안 | 등급 |
|---|---|---|
| 짧은 보관 기간 | 24시간 | 몰아서 |
| 시간 상한 | 180초 | 몰아서 |
| 속도 제한 | 같은 호스트 3초 간격, 하루 200쪽, 한 번에 동작 60개 | 몰아서 |
| 막힌 호스트 쉬는 시간 | 1시간 | 몰아서 |
| User-Agent의 안내 페이지 주소 | 없음. 정해지기 전에는 `NeededBot/0.1`만 | 사람(외부에 보이는 것) |
| `packages/lookup` 맡는 역할 | 서버 | 총괄 |
| 카카오 키를 서버에 둘지 | P2와 함께 | 사람 |
| 동시에 도는 AI 수 | 5 (`LOOKUP_MAX_AGENTS`) | 몰아서 |
| 작업 화면 사진의 크기와 보관 | 폭 320, 24시간 또는 정리하기까지, 묶음당 50MB | 몰아서 |
| 사용자 로그인으로 하는 일(글쓰기, 예약, 결제) | 하지 않는다. 기능으로 만들지 않는다 | 사람(P4) |
| 사용자 컴퓨터 실행기(데스크톱 동반 앱) | 나중의 선택지. 경계만 만든다 | 사람(만들기로 할 때) |
