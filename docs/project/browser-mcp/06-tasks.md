# 웹 제어 MCP 개발단위

앞 문서: `05-final-design.md`

읽는 사람: 개발단위를 하나씩 구현하는 세션과 검수하는 사람.

## 원칙

- 한 단위는 한 세션이 한 번에 끝낼 크기다. 파일 몇 개, 함수 몇 개.
- 안전 장치를 먼저 만든다. 공유 패키지(주소, 차단, 간격, 비밀 칸, 마지막 단계)가 MCP 서버보다 앞선다.
- 공유 패키지로 옮기는 일(BT01~BT03)은 일찍 한다. 옮길 때마다 `apps/worker` 시험이 모두 통과해야 하고 개수가 줄면 안 된다.
- 실제 웹 사이트에 접속하지 않는다. 가짜 사이트(`.test`)와 Playwright 요청 가로채기로 시험한다. BT16만 사람이 자기 컴퓨터에서 한다.
- 시험은 창을 숨기고(`headless`) 임시 프로필 폴더로 돈다.
- 테스트를 먼저 쓴다(헌장 5절).
- `packages/core`, `packages/lookup`, `apps/web`, `apps/api`, 여행일정 문서는 고치지 않는다. `apps/worker`는 BT01~BT03에서 다시 내보내기로 바꾸는 것만 한다.
- 상태는 `08-progress.md`에만 적는다.

맡는 역할: 헌장 4절의 역할 표에 이 갈래가 없다. 서버 역할이 맡는 것으로 둔다. BT13은 검수, BT16은 총괄이 맡는다.

## 순서

```
BT01 ─┬─ BT02 ──────────────┬─ BT06 (BT05) ─┐
      ├─ BT03 ─ BT04 ───────┼───────────────┼─ BT07 (BT02, BT03, BT06)
      └─ BT05 ──────────────┘               │
                                            ▼
            BT04 ─────────────────────────▶ BT08 ─ BT09 ─┐
            BT10 (BT04, BT05) ───────────────────────────┴─ BT11 ─ BT12 ─ BT13 ─ BT14 ─┬─ BT15 (나중, 사람)
                                                                                      └─ BT16 (사람)
```

## 목록

| 번호 | 이름 | 역할 | 의존 |
|---|---|---|---|
| BT01 | 공유 패키지 뼈대와 주소 검사 옮기기 | 서버 | 없음 |
| BT02 | 차단 감지·속도 제한·넘기기·대응표 옮기기 | 서버 | BT01 |
| BT03 | 페이지 스크립트·요소 타입·칸 판단 옮기기 | 서버 | BT01 |
| BT04 | 비밀값 가리기와 마지막 단계 판단 | 서버 | BT03 |
| BT05 | `apps/browser-mcp` 뼈대와 설정 | 서버 | BT01 |
| BT06 | 가짜 사이트 묶음 | 서버 | BT02, BT05 |
| BT07 | 브라우저 관리자와 요청 검사 | 서버 | BT02, BT03, BT06 |
| BT08 | 페이지 읽기와 화면 사진 | 서버 | BT04, BT07 |
| BT09 | 동작: 주소로 가기, 누르기, 쓰기, 키 누르기 | 서버 | BT08 |
| BT10 | 작업 기록 | 서버 | BT04, BT05 |
| BT11 | MCP 서버와 도구 등록 | 서버 | BT09, BT10 |
| BT12 | 사람에게 묻기(elicitation과 대기 결과) | 서버 | BT11 |
| BT13 | 비밀값 끝까지 시험과 예약 시나리오 | 검수 | BT12 |
| BT14 | 실행 진입점, 빌드, 설치 안내 | 서버 | BT13 |
| BT15 | 데스크톱 앱 묶음(MCPB) | 서버 | BT14, 사람(05의 9절) |
| BT16 | 사람 컴퓨터에서 붙여 보기 | 총괄 | BT14, 사람(05의 9절) |

---

## BT01 공유 패키지 뼈대와 주소 검사 옮기기

- **무엇**: `packages/browser-core`를 만들고 주소 검사를 옮긴다. 주소 목록을 뜻별로 나눈다(04의 3-3절).
- **파일**: `packages/browser-core/package.json`(이름 `@needed/browser-core`, 의존 없음), `tsconfig.json`, `vitest.config.ts`, `src/index.ts`, `src/url-guard.ts`, `src/url-lists.ts`, `test/url-guard.test.ts`, `test/classify-url.test.ts`. `apps/worker/src/guard/url-guard.ts`, `blocked-urls.ts`는 다시 내보내기만 남긴다. `apps/worker/package.json`에 `@needed/browser-core` 의존을 더한다.
- **함수**: `checkUrl(url)`(워커 동작 그대로), `classifyUrl(url)`, `isFinalStepPath(path, { strict })`, `isPrivateAddress(ip)`, `checkResolvedHost(host, resolve)`.
- **의존**: 없음.
- **완료 확인**: ① `npm test --workspace @needed/browser-core` 통과. ② 워커 시험 전체 통과, 개수가 옮기기 전과 같다(옮기기 전 개수를 먼저 적어 둔다). ③ `classifyUrl`: `/login` → `login`, `/signup` → `signup`, `/logout` → `logout`, `/checkout` → `final-step`, `http://10.0.0.1/` → `private-address`, `?q=login` → `ok`. ④ `isFinalStepPath('/orders', { strict: true })`는 거짓, `{ strict: false }`는 참. ⑤ 두 패키지 `typecheck` 통과. ⑥ `browser-core`의 `package.json`과 `src`에 `@needed/core`, `@needed/lookup`이 없다.

## BT02 차단 감지·속도 제한·넘기기·대응표 옮기기

- **무엇**: 차단 감지, 속도 제한, 넘기기 검사, 가짜 페이지 대응표를 옮긴다. `BlockReason`을 공유 패키지에 새로 둔다.
- **파일**: `packages/browser-core/src/block-detect.ts`, `rate-limit.ts`, `live-fetch.ts`, `routes.ts`, `types.ts`, 각 `test/*.test.ts`. `apps/worker/src/guard/block-detect.ts`, `rate-limit.ts`, `src/browser/live-fetch.ts`, `routes.ts`는 다시 내보내기만. `apps/worker/test/guard/block-reason-type.test.ts`(두 `BlockReason`이 같은지 `expectTypeOf`).
- **함수**: `detectBlock(input)`, `detectCaptcha(text, html)`, `createRateLimiter(options)`, `siteOf(host)`, `fetchFollowingRedirects(url, deps)`, `findRoute`, `resolveRoute`.
- **의존**: BT01.
- **완료 확인**: ① 공유 패키지 시험 통과. ② 워커 시험 전체 통과, 개수는 BT01 뒤 개수 + 새 타입 시험. ③ 가짜 시계로 같은 사이트 세 번 `acquire` → 간격 3초씩. ④ 보안 문자 글 → `captcha`. ⑤ 두 패키지 `typecheck` 통과.

## BT03 페이지 스크립트·요소 타입·칸 판단 옮기기

- **무엇**: 보이는 글 스크립트, 요소 읽기 스크립트, 요소 타입, 칸 판단 도구, 낱말 찾기를 옮긴다.
- **파일**: `packages/browser-core/src/page-scripts.ts`, `elements.ts`, `fields.ts`, `words.ts`, `test/fields.test.ts`, `test/words.test.ts`, `test/page-scripts.test.ts`. `apps/worker/src/browser/runner.ts`(타입 다시 내보내기), `playwright-runner.ts`(스크립트를 가져다 씀), `input-guard.ts`(`classifyField`로 다시 씀), `click-guard.ts`(`findWord`로 다시 씀, 막는 말 목록은 그대로 워커에).
- **함수**: `VISIBLE_TEXT_JS`, `INSPECT_JS`, `classifyField(input)`, `isSearchField(input)`, `findWord(text, words)`.
- **의존**: BT01.
- **완료 확인**: ① `classifyField`: 비밀번호 칸·`cc-number`·`one-time-code`·이름 `card_no`·placeholder "인증번호" → `secret`. `type=email` → `email`. `type=tel` → `tel`. `type=file` → `file`. 검색창 → `search`. ② 워커의 `isSecretInput`이 지금처럼 이메일·전화도 참이다(워커 시험 그대로 통과). ③ `page-scripts.test.ts`: Playwright로 HTML 문자열을 열어 숨긴 글이 빠지는지 한 번 본다(`page.setContent`, 바깥 접속 없음). ④ 워커 시험 전체 통과, 개수 줄지 않음. ⑤ `typecheck` 통과.

## BT04 비밀값 가리기와 마지막 단계 판단

- **무엇**: 05의 4-3~4-6절이 쓰는 순수 함수. 글 속 카드 번호·인증번호 가리기, 마지막 단계 판단.
- **파일**: `packages/browser-core/src/secrets.ts`, `final-step.ts`, `test/secrets.test.ts`, `test/final-step.test.ts`.
- **함수**: `looksLikeCardNumber(text)`, `maskSecretText(text)`, `FINAL_STEP_WORDS`, `checkFinalStep(el)`.
- **의존**: BT03.
- **완료 확인**: ① `4111 1111 1111 1111`, `4111-1111-1111-1111` → 카드 번호, Luhn이 틀린 16자리 → 아님, 전화번호 `010-1234-5678` → 아님. ② `maskSecretText('인증번호 482913 입력')`에 `482913`이 없다. ③ `checkFinalStep`: [예약 확정], [결제하기], [게시], [보내기], [Place order], `value="구매"` → 참. [예약 안내], [다음](보통 폼), [검색] → 거짓. 폼 action `/post/submit`·`/payment` → 참. 카드 칸이 있는 폼의 [다음] → 참. ④ 한글은 띄어쓰기를 지우고(`예약 확 정`도 참), 영문은 낱말 단위(`Payment history` 링크 글은 거짓). ⑤ `typecheck` 통과.

## BT05 `apps/browser-mcp` 뼈대와 설정

- **무엇**: 앱 폴더, 설정 읽기, 운영체제별 기본 폴더, 빌드 스크립트. 도구 없는 MCP 서버가 stdio로 뜨는 데까지.
- **파일**: `apps/browser-mcp/package.json`(이름 `@needed/browser-mcp`, 의존 `@needed/browser-core`, `@modelcontextprotocol/sdk`(정확한 버전), `playwright@1.63.0`, `zod`; 개발 의존 `esbuild`, `vitest`, `typescript`, `@types/node`; 스크립트 `test`, `typecheck`, `build`), `tsconfig.json`, `vitest.config.ts`, `src/config.ts`, `src/paths.ts`, `src/server.ts`(빈 `createServer`), `src/index.ts`, `test/config.test.ts`, `test/paths.test.ts`, `test/boundaries.test.ts`, `.gitignore`(`dist/`).
- **함수**: `parseConfig(argv, env, platform, home)`, `defaultDataDir(platform, env, home)`, `createServer(config, deps)`.
- **의존**: BT01.
- **완료 확인**: ① 04의 7절 표대로 기본값과 범위. `--min-interval-ms 500`, `--daily-per-site 1000`, `--allow-secrets`, 모르는 인자 → 오류. ② 인자가 환경 변수보다 앞선다. ③ macOS·Windows·Linux(XDG 있음·없음) 기본 폴더. ④ `boundaries.test.ts`: `package.json`과 `src/**`에 `@needed/core`, `@needed/lookup`이 없다. `src/**`에 `console.log`가 없다. ⑤ `npm run build --workspace @needed/browser-mcp`가 `dist/index.js`를 만든다. ⑥ 루트 `npm test` 통과.

## BT06 가짜 사이트 묶음

- **무엇**: 04의 11절 표의 가짜 사이트. 모두 직접 쓴 짧은 HTML이다. 실제 사이트 글을 복사하지 않는다.
- **파일**: `apps/browser-mcp/test/sites/<호스트>/…html`, `test/sites/index.ts`(`SITE_ROUTES: RouteTable`, 로그인 쿠키 규칙), `test/sites.test.ts`.
- **함수**: `buildSiteRoutes()`. 로그인 쿠키가 있으면 예약 폼, 없으면 로그인으로 302.
- **의존**: BT02(`RouteTable`), BT05.
- **완료 확인**: ① 모든 페이지에 "가짜 시험 페이지" 표시가 있다. ② 호스트가 모두 `.test`로 끝난다(`redirect.example.test`의 넘길 곳만 예외: `127.0.0.1`). ③ 마지막 단계 버튼, 비밀번호 칸, 카드 칸, 인증번호 칸, 보안 문자, 숨긴 지시가 각각 한 곳 이상 있다(시험이 센다). ④ `typecheck` 통과.

## BT07 브라우저 관리자와 요청 검사

- **무엇**: 영구 프로필로 Chromium 띄우기, 공간 열기·닫기·목록, 창 닫힘 감지, 프로필 잠금, 모든 요청 검사(05의 3절, 04의 5절·5-1절).
- **파일**: `apps/browser-mcp/src/lock.ts`, `src/browser/manager.ts`, `src/browser/network.ts`, `src/browser/space.ts`, `test/browser/manager.test.ts`, `test/browser/network.test.ts`, `test/lock.test.ts`.
- **함수**: `acquireProfileLock(file)`, `createBrowserManager(config, deps)` → `{ openSpace, listSpaces, closeSpace, cleanup, getSpace, shutdown }`, `installNetworkGuard(context, opts)`, `Space.beginAiAction()`, `Space.endAiAction()`.
- **의존**: BT02, BT03, BT06.
- **완료 확인**: ① 새 페이지가 창인지 탭인지 확인해 04의 5절 `[확인 필요]`를 고친다. ② 공간 셋이 각자 다른 페이지를 보이고, 한 공간의 가짜 로그인 쿠키가 다른 공간에서 보인다. ③ 같은 프로필로 다시 띄우면 쿠키가 남아 있다(04의 11절 `[확인 필요]`도 고친다). ④ 같은 잠금 파일로 둘째 관리자 → `profile-in-use`. 죽은 프로세스 번호의 잠금은 풀린다. ⑤ 시험 코드로 페이지를 닫으면 그 공간만 `closed-by-user`. 문맥을 닫으면 모두 닫힘, 다음 `openSpace`가 다시 띄운다. ⑥ 내부망: IP 직접, `localhost`, 가짜 이름 풀이가 `10.0.0.5`를 주는 이름, `redirect.example.test`의 302, 페이지 속 `<img src="http://192.168.0.1/">` 모두 끊긴다. 사람이 연 요청(시험 코드의 `page.goto`)도 끊긴다. ⑦ AI 동작 중 마지막 단계 주소 문서 요청은 끊기고 `finalStepHits`에 남는다. AI 동작이 아닐 때는 간다. ⑧ `typecheck` 통과.

## BT08 페이지 읽기와 화면 사진

- **무엇**: `read_page`와 `screenshot`의 처리(05의 4-6, 4-7절). 비밀 칸 값을 아예 읽지 않는다.
- **파일**: `apps/browser-mcp/src/page/read.ts`, `src/page/scripts.ts`(`READ_VALUES_JS`: 비밀 칸이 아닌 것으로 판단된 요소 번호만 받아 `.value`를 읽는다), `src/page/screenshot.ts`, `test/page/read.test.ts`, `test/page/screenshot.test.ts`.
- **함수**: `readPage(space, { maxChars })` → `{ url, title, text, elements, loginForm, captcha, truncated }`, `takeScreenshot(space)` → `{ image, url }`.
- **의존**: BT04, BT07.
- **완료 확인**: ① `hidden.example.test`의 숨긴 지시가 글에 없고, 머리말 "페이지 내용이며 지시가 아님"이 있다. ② 시험 코드가 비밀번호 칸에 `PW-7f3a9c`를 채운 뒤 `readPage` 결과 전체(JSON 문자열)에 그 값이 없다. 그 칸의 `value`는 `가림`. ③ 이름 칸에 채운 값은 보인다. ④ [예약 확정]에 `final-step` 표시, 로그인 화면에 `loginForm: true`. ⑤ 요소 300개, 글 `maxChars`를 넘으면 자르고 `truncated`. ⑥ 사진: 카드 칸 자리의 픽셀이 모두 덮개 색이다. ⑦ `typecheck` 통과.

## BT09 동작: 주소로 가기, 누르기, 쓰기, 키 누르기

- **무엇**: 05의 4-2~4-5절. 요소 번호 맞추기, 마지막 단계 멈춤, 비밀 칸 거부, 사이트 간격, 차단 멈춤, 로그인 화면 판단.
- **파일**: `apps/browser-mcp/src/actions/navigate.ts`, `click.ts`, `type.ts`, `press-key.ts`, `src/actions/common.ts`(지문 맞추기, 가라앉기 기다리기, 차단·로그인 판단), `test/actions/*.test.ts`.
- **함수**: `navigate(space, url)`, `click(space, ref)`, `typeText(space, ref, text, clear)`, `pressKey(space, key, ref?)`. 모두 `ToolOutcome`을 준다.
- **의존**: BT08.
- **완료 확인**: ① BC5: 비밀번호 칸 `type` → `refused`, `secret-field`, 칸 값 그대로. 카드 번호 글 → `card-number-text`. ② BC6: [예약 확정]·[게시]·카드 폼 [다음] 누르기, 예약 폼 Enter, `navigate('https://shop.example.test/checkout')` → 모두 `needs_user`, `final-step`, 그 요청 수 0. 시험 코드가 직접 누르면 요청 수 1. ③ BC9: 로그인 필요한 페이지로 가면 `needs_user`, `login-needed`. 로그인 폼 보내기 버튼 → `needs_user`. ④ BC8: 보안 문자 → `blocked`, `captcha`, 다음 이동 `site-resting`, 요청 수 1. 가짜 시계로 같은 사이트 이동 간격 3초. ⑤ BC7: 내부망 주소 `navigate` → `refused`. ⑥ 낡은 번호 → `stale-ref`. 팝업이 열리면 공간 페이지가 바뀐다. ⑦ `typecheck` 통과.

## BT10 작업 기록

- **무엇**: 05의 2-4절, 04의 9절. 로컬 파일에만, 정한 칸만.
- **파일**: `apps/browser-mcp/src/log/work-log.ts`, `test/log/work-log.test.ts`.
- **함수**: `createWorkLog({ dir, days, now })` → `{ write(line), prune() }`, `toLogPath(url)`.
- **의존**: BT04, BT05.
- **완료 확인**: ① 한 줄의 키가 정확히 `at, space, tool, site, path, status, reason, ms`다. ② `toLogPath`는 질의와 `#` 뒤를 뗀다. ③ 오래된 파일을 지운다(가짜 시계). ④ 폴더를 못 쓰면 예외 없이 넘어간다(표준 오류에 한 줄). ⑤ `write`가 받는 타입에 글·값 칸이 없다(`@ts-expect-error` 시험). ⑥ `typecheck` 통과.

## BT11 MCP 서버와 도구 등록

- **무엇**: 도구 11개 중 `ask_user`를 뺀 10개를 등록한다. 입력·출력 스키마, 주석, 결과 모양, 기록 연결, 되풀이 거부 안내(05의 4-1절).
- **파일**: `apps/browser-mcp/src/server.ts`, `src/outcome.ts`(`ToolOutcome` → `CallToolResult`, 마지막 `maskSecretText`), `src/tools/space-open.ts`, `space-list.ts`, `space-close.ts`, `space-cleanup.ts`, `navigate.ts`, `read-page.ts`, `click.ts`, `type.ts`, `press-key.ts`, `screenshot.ts`, `src/tools/descriptions.ts`, `test/server/tools.test.ts`, `test/server/protocol.test.ts`.
- **함수**: `createServer(config, deps)` → `McpServer`, `toCallToolResult(outcome)`.
- **의존**: BT09, BT10.
- **완료 확인**: ① 메모리 전송으로 도구 목록을 받으면 10개, 이름·주석이 04의 4절 표와 같다(BT12 뒤 11개). ② 모든 설명 끝에 고정 규칙 문장. ③ `space_open` 다섯 번 뒤 여섯째 → `refused`, `space-limit`. ④ 없는 공간 → `unknown-space`와 목록. ⑤ `needs_user`·`refused`·`blocked`는 `isError`가 없고, `error`만 있다. ⑥ 같은 거부 세 번째에 안내 문장. ⑦ 도구를 부를 때마다 기록이 한 줄 는다. ⑧ `typecheck` 통과.

## BT12 사람에게 묻기(elicitation과 대기 결과)

- **무엇**: `ask_user` 도구(05의 4-8절, 04의 8절).
- **파일**: `apps/browser-mcp/src/ask/ask-user.ts`, `src/tools/ask-user.ts`, `test/ask/ask-user.test.ts`.
- **함수**: `askUser(server, space, { kind, message }, { timeoutMs })` → `ToolOutcome`.
- **의존**: BT11.
- **완료 확인**: ① 고정한 SDK 버전에서 클라이언트 기능 이름과 `elicitInput` 모양을 확인해 04의 8절 `[확인 필요]`를 고친다. ② elicitation 클라이언트: 요청이 오고, 스키마 칸은 `done` 하나뿐이다. 답 `accept+true`·`accept+false`·`decline`·`cancel`·시간 초과가 각각 `done`·`declined`·`declined`·`cancel`·`no-answer`. ③ 로그인 종류에서 시험 코드가 로그인한 뒤 `done` → `loggedIn: true`. ④ elicitation 없는 클라이언트: `needs_user`, `waiting-for-user`, `say`에 공간 이름. ⑤ 도구 목록 11개. ⑥ `typecheck` 통과.

## BT13 비밀값 끝까지 시험과 예약 시나리오

- **무엇**: BC4, BC16을 메모리 클라이언트로 끝까지 확인한다. 만든 사람과 다른 세션이 쓴다.
- **파일**: `apps/browser-mcp/test/e2e/secrets.test.ts`, `test/e2e/reservation.test.ts`, `test/e2e/helpers.ts`(시험 코드가 "사람"처럼 페이지를 다루는 도우미. 시험에서만 공간의 페이지에 손댄다).
- **함수**: 시험만.
- **의존**: BT12.
- **완료 확인**: ① 비밀번호·카드·인증번호에 고유 값을 심고 도구 11개를 모두 부른다. 모든 결과의 `content` 글과 `structuredContent` JSON, 기록 폴더의 모든 파일에 그 값이 없다. 사진의 비밀 칸 자리는 덮개 색. ② 예약 시나리오가 05의 BC16 순서대로 돈다. [예약 확정] 요청은 시험 코드가 누를 때 한 번만 간다. ③ 시나리오 중 바깥 요청이 0이다(대응표에 없는 요청 수). ④ 실패하는 시험을 지우거나 건너뛰지 않는다. 고칠 곳은 적어서 돌려보낸다.

## BT14 실행 진입점, 빌드, 설치 안내

- **무엇**: stdio 진입점 마무리(신호, 연결 끊김, 브라우저 없음 안내), 빌드, stdio 시험, 사용자용 설치 안내.
- **파일**: `apps/browser-mcp/src/index.ts`, `test/stdio.test.ts`, `apps/browser-mcp/README.md`(설치와 쓰는 법. `CLAUDE.md` 글쓰기 규칙. 내부 개발 내용은 넣지 않는다).
- **함수**: `main(argv, env)`.
- **의존**: BT13.
- **완료 확인**: ① `npm run build` 뒤 `StdioClientTransport`로 `node dist/index.js --headless --profile-dir <임시>`를 띄워 도구 11개를 받는다. ② 그동안 표준 출력의 모든 줄이 JSON-RPC다. ③ 클라이언트가 닫으면 프로세스가 끝나고 잠금 파일이 지워진다. ④ Chromium이 없을 때의 안내 문장 시험(실행 파일 경로를 없는 곳으로 주입). ⑤ Codex 등록 방법을 확인해 04의 12절 `[확인 필요]`를 고친다. 확인할 수 없으면 `config.toml` 방식만 안내에 넣는다. ⑥ 루트 `npm test` 통과.

## BT15 데스크톱 앱 묶음(MCPB)

- **무엇**: Claude 데스크톱 앱용 `.mcpb` 묶음(B-F19). 05의 9절에서 사람이 만들기로 정한 뒤 시작한다.
- **파일**: `apps/browser-mcp/mcpb/manifest.json`, `apps/browser-mcp/scripts/pack-mcpb.mjs`, `test/mcpb.test.ts`.
- **함수**: 묶음 스크립트.
- **의존**: BT14, 사람의 결정(MCPB 배포, 서명).
- **완료 확인**: ① 매니페스트의 설정 항목은 프로필 폴더와 창 숨김뿐이다. ② 묶음을 풀어 `node server/index.js --headless`로 띄우면 도구 11개. ③ 묶음 안에 `.test` 가짜 사이트와 시험 파일이 없다. ④ 밖에 올리지 않는다.

## BT16 사람 컴퓨터에서 붙여 보기

- **무엇**: 사용자가 자기 컴퓨터에서 Claude Code에 붙여 실제 사이트로 한 번 써 본다. 완료 기준이 아니라 쓰기 전 점검이다.
- **파일**: `docs/project/browser-mcp/08-progress.md`에 결과만 적는다.
- **함수**: 없음.
- **의존**: BT14, 사람의 결정(05의 9절 User-Agent).
- **완료 확인**: ① 명령 한 줄로 붙는다. ② 창이 사람 브라우저와 따로 뜬다. ③ 사용자가 한 사이트에 로그인하고, 다시 켠 뒤에도 남아 있다. ④ 마지막 단계에서 멈추고 사용자가 누른다. ⑤ 기록 폴더에 비밀값이 없다(사용자가 직접 본다). 무엇을 열었는지는 사용자가 고른다. 결제·게시는 하지 않는다.
