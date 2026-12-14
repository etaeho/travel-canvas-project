# 04 기술 스펙 — 여행일정

앞 문서: `01-planning.md`, `02-features.md`, `03-dialog.md`

2026-12-14 기준이다. "지금"은 저장소에 있는 것이다. "3단계", "4단계"는 앞으로 붙일 것이다.

## 1. 한눈에

| 부분 | 지금 | 앞으로 |
|---|---|---|
| 언어 | TypeScript 5.9.3 (`strict`, `noUncheckedIndexedAccess`) | 같음 |
| 실행 환경 | Node 22 (로컬 v22.23.5, GitHub Actions `node-version: 22`) | 같음 |
| 저장소 구조 | npm workspaces. `packages/core`, `apps/web` | `packages/providers`(3단계), `packages/db`, `apps/api`(4단계) |
| 핵심 로직 | `@needed/core`. 순수 함수. 외부 호출 없음 | 같음. 확인 기록 타입이 늘어난다 |
| 웹 화면 | React 18.3.1 + Vite 7.3.8. 서버 없는 정적 앱 | 4단계 전에 Next.js 전환을 다시 본다(결정 B1) |
| 저장 | 브라우저 `localStorage` | PostgreSQL(4단계, 헌장) |
| 테스트 | Vitest 3.2.7(단위), node:test + Playwright 1.63.0(화면 끝까지) | 같음. 외부 API는 저장한 응답으로 시험 |
| AI | 없음 | Claude API, 모델 `claude-opus-5-5`(3단계) |
| 지도 | 데이터 파일과 GitHub Actions 조회 작업 | 3단계 확인 작업에서 호출 |

## 2. 저장소 구조

```
package.json               npm workspaces. test, dev:web, build:web
packages/core/             @needed/core
  src/types.ts             공용 타입. 데이터 팀과 같이 쓴다
  src/prefs.ts             mergePrefs
  src/travel.ts            이동 어림, 이동표 읽기, 수단 고르기
  src/time.ts              시각·날짜 계산
  src/schedule.ts          순서 찾기, 시각 매기기, 식사 시간대
  src/plan.ts              planTrip, 대안, 경고, 합계
  src/swap.ts              swapItem
  src/cost.ts              costBreakdown
  src/explain.ts           explainOrder
  test/                    9개 파일
apps/web/                  @needed/web
  src/App.tsx              화면 전환, 교체, 저장
  src/data.ts              경주 데이터 읽기, 선택지
  src/screens/             PrefsScreen, TripScreen, PicksScreen, PlanScreen
  src/components/          PlaceSheet, controls
  src/lib/                 draft, plan(buildPlan), session, route, search, status, format, cost, conditions, core-extra
  e2e/gyeongju.e2e.cjs     경주 장면을 브라우저로 끝까지 누른다
data/gyeongju/             places.json, drive-matrix.json, trip-2026-12-05.json, naver-routes.json, geocode-result.json, README.md
scripts/geocode.mjs        좌표·이동 조회 작업
.github/workflows/geocode.yml  위 작업을 GitHub Actions에서 돌린다
```

## 3. 명령

| 명령 | 하는 일 | 2026-12-14 결과 |
|---|---|---|
| `npm test` (저장소 맨 위) | 두 패키지의 Vitest | core 9파일 126건 통과, web 6파일 81건 통과 |
| `npm run build:web` | `tsc --noEmit && vite build` | 성공. JS 271.09kB(gzip 82.78kB) |
| `npm run test:e2e --workspace @needed/web` | 빌드 뒤 Playwright로 4건 | 4건 통과 |

주의:

- `test:e2e`는 `apps/web/e2e/__screens__/*.png`를 다시 쓴다. 이 그림들은 저장소에 들어 있다. 돌리면 파일이 바뀐다.
- Playwright는 `apps/web/package.json`에 적혀 있지 않다. 설치된 것을 쓴다. 새 환경에서는 따로 설치해야 할 수 있다(확인 필요).

## 4. 핵심 로직의 API

서버가 없으므로 핵심 로직의 함수가 곧 API다. 웹 화면은 계산을 다시 짜지 않고 이 함수를 부른다.

| 함수 | 입력 → 출력 | 기능 |
|---|---|---|
| `mergePrefs(defaults, overrides)` | 취향, 이번 값 → `{ effective, overriddenKeys }` | F05 |
| `planTrip(request, prefs, places, { travelTable? })` | → `Plan` | F06 |
| `chooseTravelWithTable(a, b, opts)` | → `TravelEstimate \| null` | F07 |
| `estimateTravel`, `chooseTravel`, `lookupTravel` | 어림, 이동표 읽기 | F07 |
| `swapItem(plan, dayIndex, itemIndex, altPlaceId, ctx)` | → 새 `Plan`. 안 되면 `SwapError` | F09 |
| `costBreakdown(plan, ctx)` | → `CostBreakdown` | F11 |
| `explainOrder(plan, dayIndex)` | → 한국어 두 문장 | F08 |

`SwapError.code`: `OUT_OF_RANGE`, `MINE`, `FIXED`, `NOT_ALTERNATIVE`, `UNKNOWN_PLACE`.

내보내는 기준값: `STOPS_PER_DAY`(5), `STOPS_PER_DAY_ELDER`(4), `AUTO_PICK_MAX_DRIVE_MIN`(30), `AUTO_PICK_WALK_FACTOR`(2), `GAP_WARNING_MIN`(90), `LONG_WALK_FACTOR`(3), `LONG_WALK_MIN`(45), `DAY_START_DEFAULT`('09:30'), `DAY_END_DEFAULT`('20:30'), 꼬리표 `야경`, `어르신주의`, `폐업 표시`. 이동 어림값: 걷기 ×1.3, 시속 4.5km(어르신 3.5km), 차 ×1.4, 시속 30km, 주차 5분.

## 5. 저장

**지금.** 브라우저 `localStorage`에 둘을 둔다.

| 키 | 담는 것 |
|---|---|
| `needed.prefs.v1` | `Prefs` |
| `needed.session.v2` | `{ draft, swaps, planned }`. 일정 자체가 아니라 조건과 교체를 둔다. 열 때마다 일정을 다시 만든다 |

읽을 때 모양을 검사한다. 틀리면 버린다. 저장소가 막혀도 앱은 돈다.

**4단계.** 헌장대로 PostgreSQL을 쓴다. 표 초안은 05의 5.3절에 있다. DB를 둘 곳은 사용자가 정한다(헌장 9절).

## 6. 외부 API

키는 GitHub 저장소 Secrets에 있다. 조회 작업(`scripts/geocode.mjs`)이 GitHub Actions에서 읽는다. 저장소와 화면 코드에는 키가 없다.

| API | 쓰는 곳 | 지금 되는가 | 근거 |
|---|---|---|---|
| 구글 장소 검색(Places API, Text Search) | 좌표, 영업시간, 영업 상태 | 된다 | 커밋 `ac52700`의 `geocode-result.json`: 27곳 모두 값을 받음. 지금 작업은 좌표가 있는 곳은 묻지 않는다 |
| 구글 길찾기(Routes API) | 차·걷기 시간 | 한국에서 경로가 안 나온다 | `geocode-result.json`: 6구간 모두 차·걷기 "no route returned" |
| 카카오모빌리티 길찾기 | 차 시간과 거리 | 된다 | `drive-matrix.json`: 324쌍 받음, 1쌍 실패(5m 안이라 경로 없음). 2026-12-03 받음 |
| 카카오 로컬(주소·키워드 검색) | 장소 검색, 좌표 | 쓸 수 없다. 앱 설정에서 꺼져 있다(403) | `geocode-result.json`. 결정 대기 P3 |
| 네이버 지도 | 없음 | API로 쓰지 않는다 | `naver-routes.json`은 사람이 웹 길찾기에서 옮긴 참고값이다. 코드는 읽지 않는다 |

카카오 로컬 응답과 구글 장소 데이터는 오래 저장하는 데 제한이 있을 수 있다. 이용 약관 원문은 확인하지 않았다. 3단계 공급자를 만들 때 확인한다(확인 필요).

## 7. AI (3단계)

| 항목 | 값 |
|---|---|
| API | Claude API, 공식 TypeScript SDK `@anthropic-ai/sdk` |
| 모델 | `claude-opus-5-5` |
| 쓰는 곳 | F17 AI 날짜 확인. 장소 + 방문 날짜로 쉬는 날, 임시 휴관, 공사, 행사, 통제를 찾는다 |
| 도구 | 서버 쪽 웹 검색 도구(`web_search_20260318`). 횟수는 `max_uses`로 막는다 |
| 응답 형식 | 구조화 출력(`output_config.format`)으로 JSON 스키마를 지킨다. 받은 뒤에도 코드가 다시 검사한다 |
| 생각 | 이 모델은 생각을 끌 수 없다. 깊이는 `output_config.effort`로 정한다. 기본이 `medium`이므로 값을 적어 둔다 |
| 거절 대비 | 거절(`stop_reason: "refusal"`)을 먼저 검사한다. 대체 모델 설정(`fallbacks`)을 켤지 구현 때 정한다 |
| 쓰지 않는 곳 | 순서 짜기, 이동 시간. 이 둘은 핵심 로직과 지도 API가 한다 |
| 키 | `ANTHROPIC_API_KEY`. 어디에 둘지는 결정 대기 P2(기본안: 서버 환경 변수와 GitHub Secrets) |
| 비용 | 응답의 `usage`로 토큰을 잰다. 2026-11 가격표 기준 입력 100만 토큰 4달러, 출력 100만 토큰 20달러(확인 필요). 웹 검색은 따로 값이 든다. 구현 때 가격을 다시 확인한다 |

SDK 함수 이름과 매개변수는 구현할 때 공식 문서로 다시 확인한다. 이 표는 설계 기준이다.

## 8. 서버 API (4단계 초안)

4단계 전에는 서버가 없다. 3단계 확인 작업은 GitHub Actions에서 돌리는 일괄 작업이다(05의 4절).

4단계 REST 초안:

| 메서드 | 경로 | 하는 일 | 기능 |
|---|---|---|---|
| POST | `/auth/invite` | 초대 코드로 가입 | F19 |
| GET | `/trips` | 내 여행 목록 | F20 |
| POST | `/trips` | 여행 저장(조건, 교체) | F20 |
| GET | `/trips/:id` | 여행 열기. 일정은 핵심 로직으로 다시 만든다 | F20 |
| POST | `/trips/:id/share` | 보기 전용 링크 만들기 | F21 |
| GET | `/s/:token` | 링크로 보기. 가입 없음 | F21 |
| GET | `/trips/:id/checks` | 그 여행의 확인 기록 | F16 |

틀(Next.js 라우트 또는 별도 서버)은 B1 재검토 때 정한다.

## 9. 제약

- **공개 저장소.** 장비 이름, 내부 IP, 계정 이름, 키를 적지 않는다.
- **키는 저장소에 두지 않는다.** GitHub Secrets나 서버 환경 변수에만 둔다. 브라우저로 보내지 않는다.
- **이동 시간을 지어내지 않는다.** 좌표가 없으면 `null`이다. AI가 이동 시간을 내지 않는다.
- **"확인됨"은 장치로 지킨다.** 근거가 없는 "확인됨"은 테스트가 막는다.
- **테스트는 외부를 부르지 않는다.** 저장한 응답으로 시험한다. 실제 호출은 완료 확인 때 한 번 한다.
- **비용.** 돈이 드는 호출은 사람이 정한다(`CLAUDE.md` 결정 관리). 일정 한 건마다 비용을 남긴다.
- **기존 `index.html`은 고치지 않는다.**
- **광고·제휴 코드는 넣지 않는다.**
- **휴대폰 폭.** 390px에서 가로로 넘치지 않는다. 누르는 곳은 44px 이상이다(화면 끝까지 테스트가 본다).

## 10. 헌장과 다른 점

헌장 10절은 "Next.js 웹, TypeScript 서버, PostgreSQL"이다. 지금 화면은 Vite와 React다. 결정 B1에 따라 4단계 시작 전까지 Vite 앱에 붙인다. 그때 Next.js로 옮길지 다시 본다.
