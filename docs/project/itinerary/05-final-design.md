# 05 최종 설계문서 — 여행일정

앞 문서: `01-planning.md`, `02-features.md`, `03-dialog.md`, `04-tech-spec.md`

이 문서는 01~04를 합쳐 고정한 기준이다. 사람이 이 문서의 목표, 제약, 완료 기준을 승인한다. 그 안의 세부는 에이전트가 정하고 `decisions.md`에 남긴다. 예전 설계(`docs/superpowers/specs/2026-11-26-travel-schedule-helper-design.md`)의 내용은 여기로 옮겼다.

상태: 승인 전. 2026-12-14 작성.

## 1. 목표와 범위

- **목표.** 경주 1박 2일 가족 여행 장면이 처음부터 끝까지 돌아간다. 완료 지점은 초대한 사람이 쓰는 웹 앱이다(결정 D5).
- **핵심 둘.** 가장 덜 움직이는 일정을 짠다. 항목마다 대안을 주고, 바꾸면 이동과 경비를 다시 계산한다.
- **기본.** 그날 그 시각에 갈 수 있는지 확인 상태와 근거를 붙인다.
- **범위 밖.** 예약·결제 대행, 가격 비교, 내비게이션, 동시 편집, 광고·제휴(D2), 해외, 휴대폰 앱(D1), AI 웹 탐색(웹 에이전트 갈래).

## 2. 지키는 규칙

모든 단위가 지킨다. 테스트로 강제하는 것과 아직 강제하지 못한 것을 "지키는 곳"에 나눠 적는다.

| 번호 | 규칙 | 지키는 곳 |
|---|---|---|
| R1 | 꼭 갈 곳은 빼지 않는다. 안 맞으면 묻는다(D3, D12). | 빼지 않는 것은 `planTrip`, 테스트 `scenario.test.ts` ③. 쉬는 날이면 묻는 것은 `Plan.conflicts`, 테스트 `conflict.test.ts`와 e2e(T34). |
| R2 | 시간을 정한 일정은 움직이지 않는다. | `planTrip`, `swapItem`(`FIXED`) |
| R3 | 이동 시간을 지어내지 않는다. 좌표가 없으면 `null`. | `estimateTravel`, `chooseTravelWithTable` |
| R4 | 확인하지 않은 것을 "확인됨"으로 적지 않는다. 근거 없는 "확인됨"은 테스트가 실패한다. | `itemBadge`(지금), 확인 기록 검사(3단계, T23) |
| R5 | 모르는 값은 0이나 "그대로"로 적지 않는다. "알 수 없습니다"로 적는다. | `reasonFor`, 경비 화면 |
| R6 | 계산은 핵심 로직이 한다. 화면은 다시 짜지 않는다. | 헌장 4절 |
| R7 | 테스트는 외부 API를 부르지 않는다. | 3단계 공급자 테스트 |
| R8 | 키는 저장소와 브라우저에 두지 않는다. | GitHub Secrets, 서버 환경 변수 |
| R9 | AI는 이동 시간을 내지 않는다. 순서도 정하지 않는다. | 3단계 설계(4절) |

## 3. 구조

### 3.1 지금 (1·2단계)

```
data/gyeongju/places.json ─┐
data/gyeongju/drive-matrix.json ─┼─▶ apps/web/src/data.ts
data/gyeongju/trip-2026-12-05.json ┘          │
                                              ▼
 질문 화면 ─▶ Draft ─▶ buildRequest ─▶ mergePrefs ─▶ planTrip ─▶ Plan ─▶ 일정표
   (localStorage에 Draft, 교체 목록)             ▲                    │
                                                └──── swapItem ◀─────┘ 대안 바꾸기
```

- 웹 앱은 서버 없이 돈다. 데이터는 빌드할 때 묶는다.
- 일정은 저장하지 않는다. 조건과 교체 목록을 저장하고 열 때마다 다시 만든다(`buildPlan`).

### 3.2 3단계: 확인 작업

서버를 만들기 전에 확인 작업을 일괄 작업으로 돌린다. GitHub Actions에서 사람이 눌러 시작한다. 지금의 좌표 조회 작업과 같은 방식이다.

```
[GitHub Actions: check-trip, 사람이 시작]
  packages/providers/src/jobs/checkTrip.ts
    1. 여행 파일과 장소 파일을 읽는다
    2. 구글 장소 공급자 ──▶ 영업 상태, 영업시간 (F14)
    3. 카카오 이동 공급자 ─▶ 이동표 갱신(필요할 때만) (F15)
    4. @needed/core planTrip ─▶ Plan
    5. Claude 확인 공급자 ──▶ 항목마다 Check[] (F17)
    6. 비용 기록 ──────────▶ UsageEntry[] (F18)
    7. 결과 파일 쓰기 ─────▶ data/gyeongju/runs/<날짜>-<runId>.json
                              │
                              ▼
  apps/web: 결과 파일의 확인 기록을 일정 항목에 붙여 보인다 (F16, T32)
```

- 공급자는 `packages/providers`에 둔다. 헌장의 데이터·확인 역할이 맡는다.
- 공급자마다 같은 모양의 함수다. 실제 호출 함수와 저장한 응답으로 도는 함수를 바꿔 끼운다(R7).
- 결과 파일에 공급자 원본 응답을 넣을지는 약관 확인 뒤 정한다. 기본안은 판정과 근거 링크만 넣는 것이다.

### 3.3 4단계 이후

```
apps/web ──REST──▶ apps/api ──▶ @needed/core
                      │      └─▶ packages/providers (확인 작업)
                      ▼
                 packages/db (PostgreSQL)
```

웹 틀은 B1 재검토 때 정한다. Next.js로 가면 `apps/api` 대신 그 안의 라우트가 될 수 있다.

## 4. 3단계의 AI와 지도 쓰임

| 일 | 맡는 것 | 이유 |
|---|---|---|
| 순서 짜기, 시각 매기기, 대안 고르기 | 핵심 로직 | 계산으로 나온다. 같은 입력이면 같은 답이다. 테스트할 수 있다. |
| 차 이동 시간 | 카카오모빌리티 | 한국에서 경로를 준다. 구글 길찾기는 한국에서 경로가 없다. |
| 걷는 시간 | 좌표 어림 | 걷기 경로 API가 없다. 어림한 값이라고 표시한다. |
| 좌표, 영업시간, 영업 상태 | 구글 장소 검색 | 된다. 카카오 로컬은 사용 설정 뒤에 비교한다(P3). |
| 그날 갈 수 있는지(쉬는 날, 임시 휴관, 공사, 행사, 통제) | Claude + 웹 검색 | 지도 API가 주지 않는다. |

**확인 상태를 정하는 기본안.**

- 지도 정보나 AI 웹 검색만으로는 "일부 확인"까지다.
- "확인됨"은 공식 출처의 실제 페이지에서 값을 본 경우만이다. 방법은 둘이다. ① 사람이 공식 출처를 직접 보고 근거 링크와 함께 적었다(`provider: 'curated'`). ② 웹 에이전트 서버가 공식 호스트 페이지의 실제 글에서 근거 문구를 찾았다(웹 에이전트 05의 4-4절).
- "문제"는 근거 링크가 있어야 한다.
- 근거가 없으면 "확인 전"이다.

두 갈래가 같은 기준을 쓴다(결정 기록 B6).

## 5. 데이터 모델

### 5.1 지금 있는 것 (`packages/core/src/types.ts`)

| 타입 | 담는 것 | 주요 필드 |
|---|---|---|
| `Place` | 장소 하나. 데이터 팀과 같이 쓴다. 필드 이름을 바꾸지 않는다. | `id`, `name`, `category`(stay·meal·cafe·sight·activity·bar), `lat`, `lng`, `address`, `hours`(요일별 열고 닫는 시각), `closedDays`, `stayMinutes`, `costPerPerson`(원), `tags`, `elderNote`, `verification{status: verified·partial·unverified, checkedAt, sources, notes}` |
| `Prefs` | 취향 | `maxWalkMin`(`null`은 한도 없음), `maxWaitMin`(받지만 쓰지 않음), `hasCar`, `likes`, `mood`(예전 값, `likes`와 합쳐 씀) |
| `TripRequest` | 여행 조건 | `city`, `startDate`, `endDate`, `party{count, withElder}`, `budgetPerPerson`, `stayId`, `mustVisit[]`, `fixed[]{placeId, date, start, end}`, `arriveAt?`, `leaveBy?` |
| `TravelTable` | 차 이동표 | `source`, `minutes{'idA\|idB'}`, `meters?`. 한 쌍을 양방향에 쓴다 |
| `TravelEstimate`, `Leg` | 구간 | `minutes`, `meters`, `mode`(walk·car), `source`, `overLimit` |
| `Alternative` | 대안 | `placeId`, `name`, `reason`, `delta{walkMinutes, driveMinutes, costPerPerson, unknown{travel, cost}}` |
| `PlanItem` | 일정 항목 | `placeId`, `name`, `category`, `start`, `end`, `mine`, `fixed`, `legFromPrev`, `status`(ok·closed·afterHours·unverified), `alternatives` |
| `OrderStats` | 순서를 고른 근거 | `travelMinutes`, `walkMinutes`, `driveMinutes`, `worstTravelMinutes`, `considered`, `method`, `nightMoved`, `nightDaytime` |
| `PlanDay`, `Plan` | 일정 | `days[]{date, items, order}`, `totals{walkMinutes, driveMinutes, costPerPerson, estimatedLegs}`, `warnings[]` |
| `PlanContext` | 다시 계산에 쓰는 묶음 | `request`, `prefs`, `places`, `travelTable?` |
| `CostBreakdown` | 경비 나누기 | `byCategory`, `unknownPlaceIds`, `total`, `totalForParty` |

웹 쪽 타입(`apps/web/src/lib/`): `Draft`(질문 화면의 답), `Pick`(고른 곳과 정한 시간), `AppliedSwap{date, fromPlaceId, toPlaceId}`, `Session{draft, swaps, planned}`. 웹 에이전트 갈래가 `Session`에 `placeOverrides`(사용자가 고른 충돌 값)와 `spaceId`(여행 묶음)를 더한다(웹 에이전트 05의 4-7절).

### 5.2 3단계에 더하는 것 (`packages/core/src/types.ts`에 추가)

`Place`와 `PlanItem`의 기존 필드는 바꾸지 않는다. 새 타입을 더한다.

```ts
export type CheckStatus = 'verified' | 'partial' | 'problem' | 'unverified';
export type CheckKind = 'open' | 'closure' | 'event' | 'exists';
export type CheckProvider = 'curated' | 'google-places' | 'claude-web-search' | 'user';

/** 장소 + 방문 날짜 단위의 확인 한 건 */
export interface Check {
  placeId: string;
  /** 'YYYY-MM-DD' */
  date: string;
  kind: CheckKind;
  status: CheckStatus;
  /** 한국어 한 줄. 무엇을 봤는지 */
  finding: string;
  /** 근거 링크. 'verified'와 'problem'은 하나 이상 */
  sources: string[];
  provider: CheckProvider;
  /** ISO 시각 */
  checkedAt: string;
  expiresAt: string | null;
}

/** 호출 한 번의 사용량 */
export interface UsageEntry {
  step: 'places' | 'routes' | 'check';
  provider: string;
  model: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  searchCount: number | null;
  apiCalls: number;
  /** 미국 달러. 모르면 null */
  costUsd: number | null;
  at: string;
}

/** 확인 작업 한 번의 결과 파일 */
export interface CheckRun {
  runId: string;
  tripFile: string;
  startedAt: string;
  finishedAt: string;
  checks: Check[];
  usage: UsageEntry[];
  totals: { costUsd: number; unknownCostEntries: number; inputTokens: number; outputTokens: number; searchCount: number };
}
```

새 함수(핵심 로직):

- `validateCheck(check): string[]` — 규칙 위반 목록. `verified`는 `provider === 'curated'`이고 `sources`가 있어야 한다. `problem`은 `sources`가 있어야 한다.
- `itemCheckStatus(checks, placeId, date): CheckStatus` — 문제가 하나라도 있으면 `problem`. 모두 `verified`면 `verified`. `partial`이 있으면 `partial`. 아니면 `unverified`.

`Check`의 상태는 예전 설계의 다섯 가지(verified, corrected, problem, partial, unverified) 가운데 `corrected`를 뺐다. 고친 값은 `finding`에 적는다.

### 5.3 4단계 표 초안 (PostgreSQL)

| 표 | 담는 것 | 주요 열 |
|---|---|---|
| `users` | 사람 | `id`, 로그인 공급자 ID, `created_at` |
| `invite_codes` | 초대 코드 | `code`, `max_uses`, `used`, `expires_at` |
| `user_prefs` | 취향 | `user_id`, `prefs`(JSONB) |
| `trips` | 여행 | `id`, `owner_id`, `title`, `request`(JSONB), `overrides`(JSONB), `place_overrides`(JSONB, 웹 에이전트에서 고른 값), `space_id`, `effective_prefs`(JSONB, 만든 때의 값), `created_at`, `updated_at` |
| `trip_swaps` | 교체 | `trip_id`, `seq`, `date`, `from_place_id`, `to_place_id` |
| `trip_shares` | 공유 링크 | `trip_id`, `token`, `revoked_at` |
| `places` | 장소 | `Place`와 같은 필드. 원본은 `data/` 파일 |
| `checks` | 확인 기록 | `Check`와 같은 필드 |
| `usage_log` | 사용량 | `trip_id` 또는 `run_id`, `UsageEntry`와 같은 필드 |
| `visits` | 방문 기록(5단계) | `trip_id`, `place_id`, `visited_at` |

일정 자체는 저장하지 않는다. 지금처럼 조건과 교체로 다시 만든다. 같은 입력이면 같은 일정이 나온다. 장소 데이터가 바뀌면 일정도 바뀔 수 있다. 이것을 막아야 하는지는 4단계에서 본다(확인 필요).

## 6. 화면과 대화 흐름

자세한 흐름은 03에 있다. 화면 넷과 주소는 이렇다.

| 화면 | 주소 | 의도 | 기능 |
|---|---|---|---|
| 질문 1 취향 | `#prefs` | I01 | F01 |
| 질문 2 여행 조건 | `#trip` | I02, I03, I11 | F02 |
| 질문 3 꼭 갈 곳 | `#picks` | I04, I05 | F03, F04, F05 |
| 일정표(탭: 일정, 숙소, 경비) | `#plan` | I06~I10, I12, I13 | F06~F13 |

화면 규칙:

- 저장한 취향이 없으면 질문 1부터 연다.
- 조건에 문제가 있으면 다음으로 가지 못한다. 일정표 주소를 열어도 질문 2로 보낸다.
- 확인 상태는 색만으로 구분하지 않는다. 글자를 함께 쓴다.
- 390px 폭에서 가로로 넘치지 않는다. 누르는 곳은 44px 이상이다.

3단계에서 바뀌는 것(T32): 일정 항목의 상태 표시에 그날의 확인 기록을 쓴다. 장소 창에 "이 날의 확인" 칸을 더한다. 문제 항목은 이유 한 줄을 보인다.

## 7. 단계별 완료 기준과 지금 상태

기준은 헌장 3절 그대로다. 증거는 2026-12-14에 돌린 결과다.

| 단계 | 완료 기준 | 상태 | 증거 |
|---|---|---|---|
| 1 핵심 로직 | ① 테스트가 모두 통과한다. | 채움 | core 126건 통과 |
| | ② 경주 장면을 넣으면 일정이 나온다. | 채움 | `scenario.test.ts` "경주 가족 여행", `gyeongju-data.test.ts` "produces a plan for both days" |
| | ③ 꼭 갈 곳이 하나도 빠지지 않는다. | 채움 | `scenario.test.ts` "③ misses no mustVisit" |
| | ④ 걷는 한도를 넘는 구간이 표시된다. | 채움 | `scenario.test.ts` "④ flags every leg over the 10-minute limit" |
| | ⑤ 대안으로 바꾸면 걷는 시간과 경비 합계가 바뀐다. | 채움 | `scenario.test.ts` "⑤ changes …" 두 건 |
| 2 웹 화면 | ① 브라우저에서 경주 장면을 처음부터 끝까지 누를 수 있다. | 채움 | e2e "처음 여는 사람", "예시 불러오기" 통과 |
| | ② 휴대폰 폭에서 가로로 넘치지 않는다. | 채움 | e2e 390px·1280px 검사 통과 |
| | ③ 화면 테스트가 통과한다. | 채움 | web 81건, e2e 4건 통과 |
| 3 실제 데이터 | ① 실제 API로 경주 일정이 나온다. | 일부 | 카카오 이동표로 일정이 나온다. AI 연결은 없다 |
| | ② 항목마다 확인 상태와 근거가 붙는다. | 일부 | 장소 단위 상태와 출처는 있다. 날짜 단위 기록은 없다 |
| | ③ 일정 한 건의 비용이 기록된다. | 안 됨 | — |
| 4 계정과 저장 | ① 초대 코드로 가입 ② 저장하고 다시 열기 ③ 링크로 가입 없이 보기 | 시작 전 | — |
| 5 여행 중 | ① 버튼으로 방문 기록 ② 다음 일정을 바꾸면 뒤 일정이 맞춰짐 ③ 빈 시간에 걸어서 갈 곳 | 시작 전 | — |

1·2단계의 검수 기록(만든 사람과 다른 사람이 확인)은 찾지 못했다. 커밋 `e224352`의 메시지는 "not yet reviewed"다. 검수 여부는 확인 필요.

3단계 시작 조건: Claude API 키(P2). 카카오 장소 검색은 없어도 시작한다(P3는 비교 때만 필요).

## 8. 어긋나는 곳 점검

문서끼리, 문서와 코드가 다른 곳이다. "정리"는 이 문서에서 기준으로 정한 것이다. "넘김"은 다른 사람이 정하거나 고쳐야 하는 것이다.

| # | 어긋남 | 어디 | 처리 |
|---|---|---|---|
| C1 | 헌장은 Next.js·TypeScript 서버·PostgreSQL. 코드는 Vite·React 정적 앱. | 헌장 10절, `apps/web` | 정리: B1대로 4단계 전까지 Vite. 4단계 전에 다시 본다. |
| C2 | D3는 "안 맞으면 먼저 묻는다". 코드는 묻지 않았다. 쉬는 날이면 여는 날로 스스로 옮기고, 옮길 곳이 없으면 경고만 했다. | `planTrip`, 03의 I12 | 풀림(T34, D12): `planTrip`은 옮기지 않고 `Plan.conflicts`로 묻는다. 일정표에 묻는 칸이 뜬다. 옮기기, 그대로 두기, 빼기 가운데 사용자가 고른다. |
| C3 | 데이터 README는 25곳, 확인됨 0곳, 좌표 없는 곳 17곳. 실제 파일은 27곳(식당 8, 숙소 4), 확인됨 12곳, 좌표 없는 곳 0곳. | `data/gyeongju/README.md`, `places.json` | 넘김: 데이터·확인 역할이 README를 고친다. |
| C4 | 확인됨 12곳의 근거가 확인됨 기준에 맞는지 모른다. 예: 영양숯불갈비는 확인됨인데 메모에 "영업시간은 출처가 엇갈린다"고 적혀 있다. 여러 곳 메모에 "좌표는 출처를 찾지 못했다"가 남아 있다. README는 "출처 누리집을 직접 열지 못했다"고 적었다. | `places.json` | 넘김: 4절의 기준(공식 출처 직접 확인)으로 다시 본다. 맞지 않으면 "일부 확인"으로 낮춘다. T23의 검사가 장소 데이터에도 걸리게 할지 정한다. |
| C5 | 예전 설계의 확인 상태는 다섯 가지. 코드의 `Place.verification`은 셋, `PlanItem.status`는 넷. | 예전 설계 5절, `types.ts` | 정리: 장소 상태(셋)와 항목 상태(넷)는 그대로 둔다. 날짜 단위 확인은 새 `Check`(넷)로 한다. `corrected`는 뺀다. |
| C6 | 예전 설계는 2단계에 구글 Routes로 이동 시간을 잰다. 실제로 한국에서는 경로가 나오지 않는다. | 예전 설계 5절, `geocode-result.json` | 정리: 차는 카카오모빌리티. 걷기는 어림. |
| C7 | 헌장 1절은 "AI가 가장 좋은 경로와 일정을 짠다". 지금 순서는 계산으로 짠다. | 헌장, `schedule.ts` | 정리: 순서와 이동은 계산으로 둔다(R9). AI는 그날 갈 수 있는지 확인한다. 결정 기록에 올린다. 사용자에게 보이는 말("AI가 짭니다")을 고칠지는 기획·화면 역할이 본다. |
| C8 | 웹의 경비 탭은 종류별 합을 웹 코드에서 따로 낸다. 핵심 로직에 `costBreakdown`이 생겼는데 쓰지 않는다. `core-extra.ts`는 아직 없던 함수를 느슨하게 읽는 임시 코드다. | `apps/web/src/lib/cost.ts`, `core-extra.ts` | 넘김: T35(화면이 `costBreakdown`을 쓴다). R6. |
| C9 | 진행 보고(2026-11-28)는 테스트 수, 장소 수, 알려진 문제가 지금과 다르다. | `docs/report/progress-report.html` | 넘김: 08을 바탕으로 기획·화면 역할이 고친다. |
| C10 | 기획안(사용자용)은 "링크로 보낸다", "여행 중 돕는다"를 지금 되는 것처럼 보여 준다. 예시 도시가 전주다. 앱은 경주만 된다. | `docs/report/planning-report.html` | 넘김: 기획안이라 둘 수 있다. 사용자에게 보일 때 "예정"을 표시할지 기획·화면 역할이 본다. |
| C11 | 예시 여행 파일의 `prefs.maxWaitMin`은 20. 앱은 웨이팅을 묻지 않고 일정에도 쓰지 않는다. | `trip-2026-12-05.json`, `data.ts` | 정리: 쓰지 않는 값으로 둔다. 웨이팅은 리뷰에서 AI로 뽑는 값(헌장 10절)으로 3단계 뒤에 다룬다. |
| C12 | 네이버 길찾기 값과 카카오 이동표 값이 다르다. 예: 대릉원 → 영양숯불갈비 네이버 6분, 카카오 10분. | `naver-routes.json`, `drive-matrix.json` | 정리: 코드는 카카오 값만 쓴다. 네이버 값은 참고로만 둔다. |
| C13 | 좌표 조회 결과 파일의 카카오 오류 문구에 카카오 앱 이름이 그대로 들어 있다. 공개 저장소 규칙(계정 이름 금지)에 걸릴 수 있다. | `data/gyeongju/geocode-result.json` | 넘김: 총괄이 지울지 정한다. 조회 작업이 오류 문구를 걸러 적게 고칠 수 있다. |
| C14 | `test:e2e`가 저장소에 든 화면 그림을 다시 쓴다. | `apps/web/e2e/__screens__/` | 넘김: 그림을 저장소에서 빼거나 다른 폴더에 쓰게 한다. 화면 개발 역할. |
| C15 | e2e가 쓰는 Playwright가 `package.json`에 없다. | `apps/web/package.json` | 넘김: 개발 의존성에 적는다. 화면 개발 역할. |
| C16 | 헌장의 폴더(`apps/api`, `apps/worker`, `packages/providers`, `packages/db`)가 아직 없다. | 헌장 4절 | 정리: `packages/providers`는 3단계(T24), 나머지는 4단계에서 만든다. 여행일정 갈래의 확인 작업은 `apps/worker`를 쓰지 않고 GitHub Actions로 돌린다. `apps/api`, `apps/worker`는 웹 에이전트 갈래가 먼저 만든다(웹 에이전트 WT04, WT18). |
| C17 | 머무는 시간을 모르는 곳(27곳 가운데 26곳)은 종류별 기본값을 쓰는데 화면에 알리지 않는다. | `schedule.ts`, 03의 I11 | 넘김: 알릴지 기획·화면 역할이 정한다. |

## 9. 결정 대기와 열린 질문

| 무엇 | 막는 것 | 누가 |
|---|---|---|
| P2 Claude API 키를 어디에 둘까 | T28, T31, T33 | 사람 |
| P3 카카오 장소 검색 사용 설정 | 카카오와 구글 장소값 비교. 3단계 완료는 막지 않는다 | 사람 |
| B1 Next.js 전환 | 4단계 시작 | 사람이 몰아서 확인 |
| 4절의 확인 상태 기준 | T23, T28 | 사람이 몰아서 확인 |
| 확인 작업 한 번에 쓸 비용 | T33(실제 실행) | 사람(돈이 드는 일) |
| 구글·카카오 응답을 파일에 남겨도 되는가 | T26, T29 | 약관 확인 필요 |
