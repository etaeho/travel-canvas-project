# 웹 제어 MCP 진행도

앞 문서: `06-tasks.md`

읽는 사람: 이 갈래를 이어 받는 새 세션, 총괄, 검수자. 개발단위를 끝낼 때마다 고친다.

## 새 세션 시작할 때

- **지금 상태 (2026-12-15).** 문서 01~08을 썼다. 설계는 사용자가 2026-12-15 대화에서 승인했다(D15). BT01~BT03을 마쳤다. `packages/browser-core`가 생겼고 주소 검사, 차단 감지, 속도 제한, 넘기기 검사, 가짜 페이지 대응표, 페이지 스크립트, 요소 타입, 칸 판단, 낱말 찾기를 옮겼다. `apps/worker`는 이제 고치지 않는다.
- **다음 단위.** BT04, BT05를 나란히 할 수 있다.
- **막힌 것.** 없음. BT15는 MCPB 배포 결정, BT16은 User-Agent 결정을 사람이 내려야 시작한다(05의 9절).
- **먼저 읽을 것.** `CLAUDE.md`, `docs/team/charter.md`, `05-final-design.md`, 맡은 단위의 `07-prompts/BTxx.md`.
- **함께 일하는 세션.** 다른 세션이 `packages/core`, `apps/web`, 여행일정 문서를 고친다. 이 갈래는 그곳을 건드리지 않는다. `apps/worker`는 BT01~BT03에서 다시 내보내기로 바꾸는 것만 한다.
- **결정 기록.** 05의 8절에 이 갈래에서 정한 것이 있다. 총괄이 `docs/project/decisions.md`로 옮긴다.
- **확인 필요(04에 표시).** 영구 프로필의 새 페이지가 창인지 탭인지(BT07), 가짜 로그인 쿠키가 다시 띄운 뒤에도 남는지(BT07), SDK의 elicitation 이름과 모양(BT12), Codex 등록 명령(BT14).

## 단위별 진행

상태: 대기 / 진행 / 검수 대기 / 완료 / 막힘

| 번호 | 이름 | 상태 | 맡은 역할 | 끝난 날 | 확인 명령과 결과 | 이슈 |
|---|---|---|---|---|---|---|
| BT01 | 공유 패키지 뼈대와 주소 검사 옮기기 | 완료 | 서버 | 2026-12-15 | `npm test --workspace @needed/browser-core` 115개 통과. 워커 306개 통과(옮기기 전 306개). 두 패키지 `typecheck` 통과. `browser-core`에 `@needed/core`·`@needed/lookup` 없음 | 커밋 effdb22. 아래 "단위별 메모" BT01 |
| BT02 | 차단 감지·속도 제한·넘기기·대응표 옮기기 | 완료 | 서버 | 2026-12-15 | `npm test --workspace @needed/browser-core` 182개 통과. 워커 307개 통과(BT01 뒤 306 + 새 타입 시험 1). 두 패키지 `typecheck` 통과 | 커밋 fc77e45. 아래 "단위별 메모" BT02 |
| BT03 | 페이지 스크립트·요소 타입·칸 판단 옮기기 | 완료 | 서버 | 2026-12-15 | `npm test --workspace @needed/browser-core` 228개 통과. 워커 307개 통과(BT02 뒤와 같음). 두 패키지 `typecheck` 통과 | 아래 "단위별 메모" BT03 |
| BT04 | 비밀값 가리기와 마지막 단계 판단 | 대기 | 서버 | | | |
| BT05 | `apps/browser-mcp` 뼈대와 설정 | 대기 | 서버 | | | |
| BT06 | 가짜 사이트 묶음 | 대기 | 서버 | | | |
| BT07 | 브라우저 관리자와 요청 검사 | 대기 | 서버 | | | |
| BT08 | 페이지 읽기와 화면 사진 | 대기 | 서버 | | | |
| BT09 | 동작: 주소로 가기, 누르기, 쓰기, 키 누르기 | 대기 | 서버 | | | |
| BT10 | 작업 기록 | 대기 | 서버 | | | |
| BT11 | MCP 서버와 도구 등록 | 대기 | 서버 | | | |
| BT12 | 사람에게 묻기(elicitation과 대기 결과) | 대기 | 서버 | | | |
| BT13 | 비밀값 끝까지 시험과 예약 시나리오 | 대기 | 검수 | | | |
| BT14 | 실행 진입점, 빌드, 설치 안내 | 대기 | 서버 | | | |
| BT15 | 데스크톱 앱 묶음(MCPB) | 대기 | 서버 | | | 사람이 MCPB 배포·서명을 정해야 시작 |
| BT16 | 사람 컴퓨터에서 붙여 보기 | 대기 | 총괄 | | | 사람이 User-Agent를 정해야 시작 |

## 옮길 때 시험 개수

루트 `npm test` 기준. 워커 개수는 줄면 안 된다(BC14).

| 때 | browser-core | core | lookup | api | web | worker |
|---|---|---|---|---|---|---|
| BT01 앞 | 없음 | 135 | 85 | 24 | 150 | 306 (22파일) |
| BT01 뒤 | 115 (2파일) | 135 | 85 | 24 | 150 | 306 (22파일) |
| BT02 뒤 | 182 (6파일) | 135 | 85 | 24 | 150 | 307 (23파일, 새 `block-reason-type.test.ts` 1) |
| BT03 뒤 | 228 (9파일) | 135 | 85 | 24 | 150 | 307 (23파일) |

## 단위별 메모

### BT01

- 프롬프트가 적은 상수에 더해 `SIGNUP_PATH_TOKEN_PREFIXES`(`join`)를 두었다. `join`은 가입이고 짧은 마디라 어느 상수에도 맞지 않았다. 빠진 항목이 없는지는 `classify-url.test.ts`가 나누기 전 목록과 견주어 본다.
- `classifyUrl`은 마지막 단계를 긴 경로로만 본다(04의 3-3절 끝, 05의 4-2절). 그래서 `/orders`, `/pay`는 `ok`다. 워커의 `checkUrl`은 짧은 마디까지 보고 막아 예전과 같다.
- 뜻이 겹치면 더 조심할 쪽을 준다: 마지막 단계 > 로그아웃 > 가입 > 로그인. 로그인 호스트라도 경로가 마지막 단계면 `final-step`이다.
- `isFinalStepPath`는 퍼센트 인코딩을 풀고 소문자로 바꿔 본다. 풀 수 없으면 참이다.
- 워커가 쓰던 이름(`BLOCKED_PATH_SUBSTRINGS`, `BLOCKED_PATH_TOKEN_PREFIXES`, `BLOCKED_HOSTS`, `BLOCKED_HOST_FIRST_LABELS`)은 나눈 상수를 합쳐 `url-lists.ts`에 다시 두었다.
- 06의 완료 확인 ⑥의 `grep "@needed/"`는 패키지 이름 줄(`"name": "@needed/browser-core"`)에 걸린다. 의존은 `@needed/core`, `@needed/lookup`으로 좁혀 보았고 없다.

### BT02

- `block-detect.test.ts`를 옮기며 워커의 가짜 페이지 묶음 대신 시험 안에 짧은 가짜 페이지를 직접 적었다. 공유 패키지가 워커에 기대지 않게 하려고서다. 시험 항목의 뜻은 같다.
- `NavigationInfo`도 `NavigationGuard`가 쓰므로 함께 `types.ts`로 옮겼다. 워커 `runner.ts`는 네 타입을 다시 내보낸다.
- `detectBlock`은 보안 문자 판단을 `detectCaptcha`로 불러 쓴다. 판단 순서와 결과는 같다.
- `block-reason-type.test.ts`의 비교는 실행 때가 아니라 워커 `typecheck`에서 걸린다.

### BT03

- `classifyField`가 보는 말. 비밀: `password`, `passwd`, `pw`, `otp`, `card`, `cc`, `cvc`, `cvv`, `비밀번호`, `카드`, `인증번호`, `보안코드`, `유효기간`. 이메일: `email`, `mail`, `이메일`. 전화: `phone`, `tel`, `mobile`, `전화`, `휴대폰`. 검색: `search`, `query`, `q`, `검색`. 이 밖에 `type`(`password`·`hidden`은 비밀, `email`, `tel`, `file`)과 `autocomplete`(`cc-*`·`password`·`one-time-code`는 비밀, `email`, `tel`)를 본다.
- 판단 순서: 파일 → 비밀 → 이메일 → 전화 → 검색 → 그 밖. `type=hidden`은 늘 비밀이다.
- 워커의 `isSecretInput`은 옮기기 전에 `type=number`도 막았다. 05의 5-2절 비밀 칸에는 숫자 칸이 없어 `classifyField`는 `other`를 준다. 워커가 지금과 같게 동작하도록 숫자 칸 막기는 워커 `input-guard.ts`에 정책으로 남겼다.
- 워커의 비밀 낱말에 없던 `otp`, `인증번호`, `보안코드`, `유효기간`이 더해져 워커는 그런 칸도 막는다. 더 막는 쪽으로만 바뀌었고 워커 시험은 그대로 통과한다.
- 04의 5-2절은 라벨 글도 보라고 한다. 요소 타입(`InputInfo`)에 라벨 칸이 없어 지금은 `aria-label`까지만 본다. 라벨을 더하려면 `INSPECT_JS`를 고쳐야 해서 이번에는 옮기기만 했다. BT08에서 정한다.
- `INSPECT_JS`는 입력 칸의 `value` 속성을 읽는다. 비밀 칸의 값을 아예 읽지 않는 것(05의 4-6절)은 BT08의 `READ_VALUES_JS`에서 다룬다.
- `findWord`는 영문 말 안의 기호도 띄어쓰기로 바꿔 견준다. 워커의 막는 말 목록에는 기호가 없어 결과가 같다.
- `page-scripts.test.ts`가 Playwright를 쓰므로 `browser-core`의 개발 의존에 `playwright@1.63.0`을 더했다. 실행 의존은 여전히 없다.

## 완료 기준 현황

| 기준 | 상태 | 채우는 단위 |
|---|---|---|
| BC1 도구 11개와 주석 | 대기 | BT11, BT12 |
| BC2 여러 공간, 로그인 공유, 상한 | 대기 | BT07, BT11 |
| BC3 로그인 유지, 프로필 잠금 | 대기 | BT07 |
| BC4 비밀값이 결과·기록에 없음 | 대기 | BT08, BT13 |
| BC5 비밀 칸 쓰기 거부 | 대기 | BT09 |
| BC6 마지막 단계 멈춤 | 대기 | BT09, BT13 |
| BC7 내부망 막기 | 진행(BT01 끝) | BT01, BT07, BT09 |
| BC8 보안 문자 멈춤, 사이트 간격 | 진행(BT02 끝) | BT02, BT09 |
| BC9 로그인 화면은 사람에게 | 대기 | BT09 |
| BC10 elicitation과 대기 결과 | 대기 | BT12 |
| BC11 창 닫힘 | 대기 | BT07 |
| BC12 기록은 로컬, 표준 출력은 MCP만 | 대기 | BT10, BT14 |
| BC13 규칙을 끄는 설정 없음 | 대기 | BT05 |
| BC14 워커 시험 유지, 니디드 패키지에 기대지 않음 | 진행(BT01~BT03 끝. BT05 남음) | BT01, BT02, BT03, BT05 |
| BC15 숨긴 지시 빠짐 | 대기 | BT08 |
| BC16 끝까지 예약 시나리오 | 대기 | BT13 |

## 수정 기록

| 날짜 | 무엇 | 왜 |
|---|---|---|
| 2026-12-15 | 문서 01~08 처음 씀 | 사용자가 설계를 승인함(D15) |
| 2026-12-15 | BT01 완료 | 주소 검사를 `packages/browser-core`로 옮김 |
| 2026-12-15 | BT02 완료 | 차단 감지·속도 제한·넘기기·대응표를 `packages/browser-core`로 옮김 |
| 2026-12-15 | BT03 완료 | 페이지 스크립트·요소 타입·칸 판단·낱말 찾기를 `packages/browser-core`로 옮김 |
