# 06 개발단위 — 여행일정

앞 문서: `05-final-design.md`

05를 LLM이 한 번에 끝낼 수 있는 작은 일로 나눈다. 단위마다 무엇, 파일, 선행 단위, 완료 확인 방법을 적는다. "역할"은 헌장 4절의 역할이다. 진행 상황은 `08-progress.md`에 적는다. 이 문서는 단위의 정의만 담는다.

## 끝난 단위 (1·2단계와 데이터)

증거는 `08-progress.md`에 있다. 하위 프롬프트는 없다.

| ID | 무엇 | 파일·함수 | 선행 | 완료 확인 |
|---|---|---|---|---|
| T01 | 저장소 구조. npm workspaces, 핵심 로직 패키지, 웹 앱 | `package.json`, `packages/core/package.json`, `apps/web/package.json` | — | `npm test` |
| T02 | 취향 합치기 | `packages/core/src/prefs.ts` `mergePrefs` | T01 | `prefs.test.ts` |
| T03 | 이동 어림과 수단 고르기 | `travel.ts` `estimateTravel`, `chooseTravel` | T01 | `travel.test.ts` |
| T04 | 일정 짜기: 숙소, 시간 고정, 꼭 갈 곳, 식사, 자동 고르기, 순서 찾기, 야경, 어르신, 거리 한도 | `plan.ts` `planTrip`, `schedule.ts`, `time.ts` | T02, T03 | `plan.test.ts`, `care.test.ts`, `cap.test.ts`, `scenario.test.ts` |
| T05 | 순서 설명 | `explain.ts` `explainOrder` | T04 | `plan.test.ts`, `table.test.ts` |
| T06 | 대안 채우기와 이유 | `plan.ts` `fillAlternatives`, `reasonFor` | T04 | `usability.test.ts`, `cap.test.ts` |
| T07 | 대안 바꾸기와 다시 계산 | `swap.ts` `swapItem`, `SwapError` | T06 | `scenario.test.ts` ⑤ |
| T08 | 경비 나누기 | `cost.ts` `costBreakdown` | T04 | `usability.test.ts` |
| T09 | 경고 문구 | `plan.ts` `itemWarnings` | T04 | `usability.test.ts` |
| T10 | 경주 장소 데이터 | `data/gyeongju/places.json`, `README.md` | — | `gyeongju-data.test.ts` |
| T11 | 좌표·영업시간·이동 조회 작업 | `scripts/geocode.mjs`, `.github/workflows/geocode.yml` | T10 | 결과 파일 `geocode-result.json` |
| T12 | 차 이동표와 이동표 읽기 | `data/gyeongju/drive-matrix.json`, `travel.ts` `chooseTravelWithTable`, `lookupTravel` | T11, T03 | `table.test.ts`, `gyeongju-data.test.ts` |
| T13 | 가족 여행 파일 | `data/gyeongju/trip-2026-12-05.json` | T10 | `gyeongju-data.test.ts` |
| T14 | 질문 1 취향 화면 | `apps/web/src/screens/PrefsScreen.tsx`, `components/controls.tsx` | T02 | e2e |
| T15 | 질문 2 여행 조건 화면과 입력 검사 | `TripScreen.tsx`, `lib/draft.ts` | T14 | `draft.test.ts`, e2e |
| T16 | 질문 3 꼭 갈 곳 화면, 장소 찾기, 이번만 다른 조건 | `PicksScreen.tsx`, `lib/search.ts` | T15 | `search.test.ts`, `choices.test.ts`, e2e |
| T17 | 일정표: 조건, 합계, 확인할 것, 날짜별 일정 | `PlanScreen.tsx` `DaysTab`, `lib/conditions.ts`, `lib/format.ts` | T04, T05 | `format.test.ts`, e2e |
| T18 | 대안 교체 화면 연결과 알림 | `App.tsx` `swap`, `swapNotice` | T07, T17 | e2e |
| T19 | 숙소 탭, 경비 탭 | `PlanScreen.tsx` `StayTab`, `CostTab`, `lib/cost.ts` | T17 | e2e |
| T20 | 장소 창과 확인 상태 표시 | `components/PlaceSheet.tsx`, `lib/status.ts` | T17 | `status.test.ts` |
| T21 | 이어 보기: 저장, 화면 주소, 교체 다시 적용 | `lib/session.ts`, `lib/route.ts`, `lib/plan.ts` `buildPlan` | T18 | `session.test.ts`, e2e |
| T22 | 경주 장면 끝까지 누르기 | `apps/web/e2e/gyeongju.e2e.cjs` | T14~T21 | `npm run test:e2e --workspace @needed/web` |

## 남은 단위

### 3단계: 실제 데이터 (작게 나눔)

```
T23 ─┬─▶ T28 ─┐
     │        ├─▶ T29 ─▶ T30 ─▶ T31 ─▶ T33
T24 ─┼─▶ T25 ─┤                  │
     ├─▶ T26 ─┤                  ▼
     └─▶ T27 ─┘            T32 (T23, T30 필요)
```

| ID | 무엇 | 파일·함수 | 선행 | 완료 확인 | 역할 |
|---|---|---|---|---|---|
| T23 | 확인 기록 타입과 "확인됨" 검사 | `packages/core/src/types.ts`에 `Check`, `CheckStatus`, `CheckKind`, `CheckProvider`, `UsageEntry`, `CheckRun`. 새 `packages/core/src/checks.ts`에 `validateCheck`, `itemCheckStatus`. `index.ts`에서 내보내기. 새 `packages/core/test/checks.test.ts` | — | `npm test --workspace @needed/core` 통과. 근거 없는 `verified`, `curated`가 아닌 `verified`, 근거 없는 `problem`이 실패로 잡힘 | AI·추천 |
| T24 | 공급자 패키지 뼈대와 공통 모양 | 새 `packages/providers/` (`package.json` 이름 `@needed/providers`, `tsconfig.json`, `src/index.ts`, `src/types.ts`). `PlaceInfoProvider`, `RouteProvider`, `CheckProvider` 인터페이스, `Fetcher` 주입 방식. TS 실행 방법(tsx 또는 Node 타입 제거) 정하기 | — | `npm test` 맨 위에서 새 패키지 테스트가 돈다(빈 테스트 1건 이상) | 데이터·확인 |
| T25 | 비용 기록 | `packages/providers/src/usage.ts` `UsageRecorder`(`add`, `totals`), `prices.ts`(모델·API별 단가 표, 출처와 확인 날짜 주석) | T23, T24 | 단위 테스트: 토큰·검색·호출 합계, 단가 없으면 `costUsd: null`과 `unknownCostEntries` 증가 | 데이터·확인 |
| T26 | 구글 장소 공급자 | `packages/providers/src/google-places.ts` `googlePlaceInfo(place, fetcher)`. 응답을 좌표, 영업시간 문구, 영업 상태로 바꾼다. `test/fixtures/google-places/*.json`(저장한 응답, 키·개인 정보 없음) | T24, T25 | 저장한 응답으로 테스트 통과. 못 찾음, 오류, 사용량 한도 경우 포함. 네트워크를 부르지 않음 | 데이터·확인 |
| T27 | 카카오 이동 공급자 | `packages/providers/src/kakao-mobility.ts` `kakaoDrive(a, b, fetcher)`, `buildTravelTable(places, fetcher)`. `scripts/geocode.mjs`의 이동표 부분과 같은 규칙(한 방향, 첫 쌍 거절이면 멈춤, 실패 목록) | T24, T25 | 저장한 응답 테스트. 결과가 `TravelTable` 모양이고 `chooseTravelWithTable`에 그대로 들어감 | 데이터·확인 |
| T28 | Claude 확인 공급자 | `packages/providers/src/claude-check.ts` `claudeCheck(item, place, date, client)`. 모델 `claude-opus-5-5`, 웹 검색 도구, 구조화 출력. 결과를 `Check[]`로 바꾸고 `validateCheck`로 거름. 자동 확인은 `partial`까지(05의 4절) | T23, T24, T25 | 가짜 클라이언트 테스트: 정상, 거절, 형식 오류, 근거 없는 문제, `verified`를 낸 경우(→ `partial`로 낮춤). 사용량 기록됨 | 데이터·확인 |
| T29 | 확인 작업 | `packages/providers/src/jobs/checkTrip.ts` `runCheckTrip(opts)`. 여행 파일 → 장소 정보 → (필요하면) 이동표 → `planTrip` → 항목별 확인 → `CheckRun` 파일 쓰기. `package.json` 스크립트 `check:trip` | T26, T27, T28 | 모든 공급자를 가짜로 바꿔 끝까지 도는 테스트. 결과 파일이 `CheckRun` 모양 | 데이터·확인 |
| T30 | 결과 파일 검사 | `data/gyeongju/runs/` 폴더 규칙. `packages/core/test/gyeongju-data.test.ts`에 검사 추가: 결과 파일이 있으면 모든 `Check`가 `validateCheck`를 통과하고 `totals`가 `usage` 합과 같다 | T23, T29 | `npm test` 통과. 일부러 틀린 예시로 실패하는지 확인 | 데이터·확인 |
| T31 | GitHub Actions 작업 | 새 `.github/workflows/check-trip.yml`. `workflow_dispatch`로만 시작. Secrets에서 `ANTHROPIC_API_KEY`, `GOOGLE_MAPS_API_KEY`, `KAKAO_REST_API_KEY`를 읽는다. 결과 파일만 커밋. 로그에 키를 찍지 않는다 | T29, T30, P2 | YAML 문법 검사. 키 없이 돌리면 공급자마다 "키 없음"으로 멈추고 비용 0으로 기록 | 데이터·확인 |
| T32 | 화면에 그날의 확인 붙이기 | `apps/web/src/data.ts`(최신 결과 파일 읽기), `lib/status.ts` `itemBadge`에 확인 상태 반영("문제" 추가), `screens/PlanScreen.tsx`(문제 이유 한 줄), `components/PlaceSheet.tsx`("이 날의 확인": 무엇, 출처, 수단, 시각) | T23, T30 | `status.test.ts`에 경우 추가. 결과 파일이 없을 때 지금과 같게 보임. `npm run build:web`, e2e 통과 | 화면 개발 |
| T33 | 실제 실행과 3단계 완료 확인 | 사람이 T31을 한 번 돌린다. 결과 파일을 검토한다. 08 갱신 | T31, T32, P2 | 헌장 3단계 ①②③을 하나씩 확인. 결과 파일, 비용 합계, 화면 그림을 증거로 남김 | 검수 |

### 보완 (2단계 뒤 남은 것)

하위 프롬프트는 아직 쓰지 않는다. 선행 결정이 필요하거나 작다.

| ID | 무엇 | 파일·함수 | 선행 | 완료 확인 | 역할 |
|---|---|---|---|---|---|
| T34 | 꼭 갈 곳·시간 고정이 안 맞으면 묻기(D3) | `packages/core/src/plan.ts`가 충돌 목록을 따로 낸다(예: `Plan.conflicts`). `apps/web/src/screens/PlanScreen.tsx`에 묻는 칸 | 사람이 결정 대기 P5를 정함 | 쉬는 날 꼭 갈 곳으로 만든 일정에서 묻는 칸이 뜨고, 세 선택이 각각 맞게 동작 | AI·추천, 화면 개발 |
| T35 | 경비 탭이 핵심 로직의 `costBreakdown`을 쓴다 | `apps/web/src/lib/cost.ts`, `lib/core-extra.ts` 정리, `PlanScreen.tsx` `CostTab` | — | web 테스트, e2e 통과. 화면의 숫자가 지금과 같음 | 화면 개발 |

### 4단계: 계정과 저장 (크게 나눔)

시작 전에 B1(Next.js 전환)을 다시 본다. 아래 경로는 별도 서버를 기준으로 적었다. Next.js로 가면 경로가 바뀐다.

| ID | 무엇 | 파일·함수 | 선행 | 완료 확인 | 역할 |
|---|---|---|---|---|---|
| T36 | DB 표 정의와 변경 이력 | 새 `packages/db/`(표: 05의 5.3절). 이동(migration) 파일, 시험용 DB에서 올리고 내리기 | B1, DB를 둘 곳 | 시험용 DB에서 올림·내림 테스트 통과 | 서버 |
| T37 | 서버 뼈대와 여행 저장·열기 API | 새 `apps/api/`. `GET/POST /trips`, `GET /trips/:id`. 열 때 `planTrip`과 교체로 다시 만든다 | T36 | API 테스트: 저장한 여행을 열면 같은 일정 | 서버 |
| T38 | 초대 코드 가입과 로그인 | `apps/api` 인증, `invite_codes`. 카카오 로그인 앱 등록 필요 | T37, 사람이 앱 등록 | 맞는 코드만 가입. 틀린 코드 거절 | 서버 |
| T39 | 공유 링크 | `POST /trips/:id/share`, `GET /s/:token`. 예산·취향 숨김 | T37 | 가입 없이 열림. 끈 링크는 안 열림 | 서버 |
| T40 | 웹 화면을 서버에 붙이기 | `apps/web` 저장을 API로. 내 여행 목록. 공유 보기 화면 | T37~T39 | e2e: 가입 → 저장 → 새 브라우저에서 열기 → 링크로 보기 | 화면 개발 |

### 5단계: 여행 중 (크게 나눔)

| ID | 무엇 | 파일·함수 | 선행 | 완료 확인 | 역할 |
|---|---|---|---|---|---|
| T41 | 방문 기록 | `visits` 표, API, 일정 항목의 "다녀왔어요" 단추 | T40 | 누르면 남고 되돌릴 수 있음 | 서버, 화면 개발 |
| T42 | 남은 일정 다시 짜기 | `packages/core`에 `replanFrom(plan, dayIndex, itemIndex, now, ctx)`. 다녀온 곳과 시간 고정은 지킨다 | T41 | 다음 일정을 바꾸면 뒤 일정 시각이 맞춰지는 테스트 | AI·추천 |
| T43 | 빈 시간 추천 | `packages/core`에 `suggestNearby(position, minutes, time, ctx)`. 걸어서, 그 시각에 여는 곳, 취향 순 | T42 | 빈 시간을 넣으면 걸어서 갈 곳이 나오는 테스트 | AI·추천 |
| T44 | 여행 중 화면 | 오늘 화면. 위치는 켜 두었을 때만. 그리기 방식(A2UI)은 이때 정한다 | T41~T43 | 헌장 5단계 ①②③ 화면에서 확인 | 화면 개발 |
