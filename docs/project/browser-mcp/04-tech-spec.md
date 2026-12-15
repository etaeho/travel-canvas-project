# 웹 제어 MCP 기술 스펙

앞 문서: `01-planning.md`, `02-features.md`, `03-dialog.md`

읽는 사람: `apps/browser-mcp`와 `packages/browser-core`를 만드는 개발 팀.

표시: **[확인 필요]**는 아직 직접 확인하지 않은 것이다. 해당 개발단위에서 확인하고 이 문서를 고친다.

## 1. 지금 있는 것

웹 에이전트 갈래가 `apps/worker`에 안전 코드를 만들어 두었다. 이것을 다시 쓴다.

| 파일 | 하는 일 | 이 갈래에서 |
|---|---|---|
| `apps/worker/src/guard/url-guard.ts` | 주소 검사, 내부망 IP 판단, 이름 풀이 검사 | 공유 패키지로 옮김 |
| `apps/worker/src/guard/blocked-urls.ts` | 막는 경로·호스트 목록 | 옮기며 "로그인", "가입", "마지막 단계"로 나눔 |
| `apps/worker/src/guard/block-detect.ts` | 보안 문자·차단 판단 | 옮김 |
| `apps/worker/src/guard/rate-limit.ts` | 사이트별 간격, 하루 한도, 쉬게 하기 | 옮김 |
| `apps/worker/src/browser/live-fetch.ts` | 넘기기마다 검사하며 따라가기 | 옮김 |
| `apps/worker/src/browser/routes.ts` | 가짜 페이지 대응표 | 옮김(시험에 씀) |
| `apps/worker/src/browser/input-guard.ts` | 비밀 칸·검색 칸 판단 | 판단 도구는 옮기고, 정책은 앱마다 둠 |
| `apps/worker/src/browser/click-guard.ts` | 누르기 검사 | 낱말 찾기 도구만 옮김. 막는 말 목록은 앱마다 |
| `apps/worker/src/browser/playwright-runner.ts` | 보이는 글 스크립트, 요소 읽기 스크립트, 요청 가로채기 | 두 스크립트와 요소 타입을 옮김. 실행기는 앱마다 따로 |

웹 에이전트는 서버에서 돌고 로그인을 쓰지 않는다. 이 갈래는 사용자 컴퓨터에서 돌고 로그인을 쓴다. 그래서 규칙의 뜻이 몇 군데 다르다.

| 규칙 | 웹 에이전트(`apps/worker`) | 웹 제어 MCP(`apps/browser-mcp`) |
|---|---|---|
| 로그인 페이지 | 막음 | 연다. 사람에게 로그인을 부탁한다 |
| 입력 | 검색창에만 | 비밀 칸(비밀번호·카드·인증번호) 말고는 모두 |
| 폼 보내기 | 검색 폼만 | 마지막 단계가 아니면 보낸다 |
| GET이 아닌 요청 | 끊음 | 보낸다(로그인한 사이트가 쓴다) |
| 팝업 | 닫음 | 그 공간의 지금 창으로 삼는다 |
| 브라우저 정보 | 끝에 `NeededBot/0.1` | 브라우저 기본값 그대로(9절 사람이 정할 것) |
| 내부망, 넘기기 검사, 보안 문자 멈춤, 사이트 간격 | 같음 | 같음 |

## 2. 언어와 구조

- TypeScript, Node 22, ES 모듈. 시험은 vitest. 저장소의 다른 패키지와 같다.
- MCP: 공식 SDK `@modelcontextprotocol/sdk`. 작업 시점의 1.x 최신판을 정확한 버전으로 고정한다. 입력 스키마는 SDK가 쓰는 `zod`로 쓴다.
- 브라우저: `playwright` 1.63.0. `apps/worker`와 같은 버전이라 Chromium을 한 번만 받는다.
- 전송: 처음에는 표준 입출력(stdio)만. HTTP 전송은 만들지 않는다.
- 빌드: `esbuild`로 `dist/index.js` 하나로 묶는다. `packages/browser-core`는 안에 넣고 `playwright`와 SDK는 밖에 둔다. 저장소의 다른 패키지는 빌드 없이 TS를 바로 쓰지만, AI 도구가 `node`로 실행하려면 JS 파일이 있어야 한다.

```
packages/browser-core/        # 공유 안전 코드. 니디드 코드에 기대지 않는다
  src/url-guard.ts            # checkUrl, classifyUrl, isPrivateAddress, checkResolvedHost
  src/url-lists.ts            # 막는 주소 목록(로그인, 가입, 로그아웃, 마지막 단계, 내부망)
  src/block-detect.ts         # detectBlock, detectCaptcha
  src/rate-limit.ts           # createRateLimiter, siteOf
  src/live-fetch.ts           # fetchFollowingRedirects
  src/routes.ts               # findRoute, resolveRoute, RouteTable
  src/page-scripts.ts         # VISIBLE_TEXT_JS, INSPECT_JS
  src/elements.ts             # InputInfo, FormInfo, ElementInfo
  src/fields.ts               # classifyField, isSearchField
  src/words.ts                # findWord(text, words)
  src/final-step.ts           # FINAL_STEP_WORDS, checkFinalStep
  src/secrets.ts              # maskSecretText, looksLikeCardNumber
  src/index.ts

apps/browser-mcp/
  src/index.ts                # 실행 진입점. 설정 읽기, stdio 연결
  src/config.ts               # 인자·환경 변수 → Config
  src/paths.ts                # 운영체제별 기본 폴더
  src/lock.ts                 # 프로필 잠금
  src/browser/manager.ts      # 브라우저 띄우기, 공간 열기·닫기, 창 닫힘 감지
  src/browser/network.ts      # 모든 요청 검사(내부망, 넘기기, AI 동작 중 마지막 단계)
  src/browser/space.ts        # Space: 페이지, 요소 번호, 동작
  src/page/read.ts            # read_page 결과 만들기, 가리기
  src/page/screenshot.ts      # 비밀 칸 덮고 찍기
  src/actions/navigate.ts
  src/actions/click.ts
  src/actions/type.ts
  src/actions/press-key.ts
  src/ask/ask-user.ts         # elicitation 또는 대기 결과
  src/log/work-log.ts         # 로컬 작업 기록
  src/tools/*.ts              # 도구 정의(스키마, 주석, 처리)
  src/server.ts               # createServer(deps): McpServer
  test/sites/*.test/…         # 가짜 사이트
  test/**/*.test.ts
```

`apps/browser-mcp`는 `@needed/core`, `@needed/lookup`에 기대지 않는다(B11). `@needed/browser-core`에만 기댄다.

## 3. 공유 패키지 `packages/browser-core`

### 3-1. 왜 나누는가

안전 코드를 두 앱에 따로 두면 한쪽만 고쳐지는 일이 생긴다. 내부망 판단이 한쪽에서만 고쳐지면 다른 쪽에 구멍이 남는다. 그래서 한 곳에 두고 두 앱이 같이 쓴다.

다른 방법도 보았다.

| 방법 | 버린 이유 |
|---|---|
| `apps/browser-mcp`에 복사 | 고칠 곳이 둘이 된다 |
| `apps/browser-mcp`가 `apps/worker`를 불러 씀 | 앱이 앱에 기댄다. 워커는 `@needed/lookup`에 기댄다. B11과 어긋난다 |
| `packages/lookup`에 넣음 | 니디드 전용 패키지다. B11과 어긋난다 |

### 3-2. 옮기는 법

1. 파일을 `packages/browser-core/src/`로 옮긴다.
2. `apps/worker`의 원래 파일은 다시 내보내기만 남긴다(`export * from '@needed/browser-core'`의 필요한 이름만). 워커의 다른 코드와 시험은 고치지 않는다.
3. 옮긴 코드의 시험은 `packages/browser-core/test/`에 새로 둔다. 워커의 원래 시험은 그대로 둔다. 두 곳 모두 통과해야 한다.
4. `BlockReason` 타입은 `@needed/lookup`에서 오던 것을 `browser-core`에 같은 모양으로 새로 둔다. `packages/lookup`은 고치지 않는다. 두 타입이 같은지 워커 시험에서 `expectTypeOf`로 본다.

### 3-3. 주소 목록 나누기

지금 `blocked-urls.ts`는 로그인·가입·결제를 한 목록에 둔다. 이것을 뜻별로 나눈다.

| 목록 | 예 | 워커 | MCP |
|---|---|---|---|
| 로그인 | `login`, `signin`, 로그인 호스트 | 막음 | 연다. 로그인 화면 표시 |
| 가입 | `signup`, `register`, `join` | 막음 | 연다. 보내기는 마지막 단계 |
| 로그아웃 | `logout` | 막음 | `needs_user` |
| 마지막 단계 | `payment`, `checkout`, `booking/confirm`, `reserve/submit`, `pay`, `order` | 막음 | 폼 보내기·누르기·AI 이동이면 `needs_user` |
| 내부망 | `localhost`, `.local`, 사설 IP | 막음 | 막음 |

`classifyUrl(url)`은 `'ok' | 'login' | 'signup' | 'logout' | 'final-step'` 또는 거부 이유(`scheme`, `private-address`, `bad-url`)를 준다. 워커의 `checkUrl`은 `ok`가 아니면 모두 막아 지금과 같게 동작한다. 워커의 시험 결과가 하나도 바뀌지 않아야 한다.

`navigate`가 쓰는 마지막 단계 판단은 짧은 마디(`pay`, `order`)를 빼고 긴 경로만 본다. 주문 내역(`/orders`)을 보는 일까지 막지 않기 위해서다. 짧은 마디는 폼 보내기와 POST 요청에만 쓴다.

## 4. 도구

도구 이름은 영어 소문자와 밑줄. 설명은 한국어와 영어를 함께 적는다(여러 AI 도구가 읽는다). 모든 도구 설명 끝에 고정 규칙 한 줄을 붙인다: "비밀번호·카드·인증번호를 다루지 않고, 마지막 단계 버튼은 사용자가 누른다."

| 도구 | 입력 | readOnlyHint | destructiveHint | idempotentHint | openWorldHint |
|---|---|---|---|---|---|
| `space_open` | `name?: string(≤40)`, `url?: string` | false | false | false | true |
| `space_list` | 없음 | true | false | true | false |
| `space_close` | `space: string` | false | false | true | false |
| `space_cleanup` | `idleMinutes?: int(1~1440, 기본 30)`, `all?: boolean` | false | false | true | false |
| `navigate` | `space`, `url: string(≤2048)` | false | false | false | true |
| `read_page` | `space`, `maxChars?: int(1000~50000, 기본 20000)` | true | false | true | true |
| `click` | `space`, `ref: string` | false | true | false | true |
| `type` | `space`, `ref`, `text: string(≤1000)`, `clear?: boolean(기본 true)` | false | false | false | true |
| `press_key` | `space`, `key: enum`, `ref?: string` | false | true | false | true |
| `screenshot` | `space` | true | false | true | true |
| `ask_user` | `space`, `kind: 'login' \| 'final-step' \| 'confirm'`, `message: string(≤300)` | true | false | false | false |

- `click`, `press_key`는 사이트에 무언가를 남길 수 있어 `destructiveHint: true`다. 마지막 단계는 막지만, 장바구니 담기 같은 일은 할 수 있다.
- `press_key`의 `key`: `Enter`, `Tab`, `Escape`, `Backspace`, `ArrowUp`, `ArrowDown`, `ArrowLeft`, `ArrowRight`, `PageUp`, `PageDown`, `Home`, `End`, `Space`.
- 공간 번호는 `s` + 숫자. 요소 번호는 `e` + 숫자.

### 4-1. 공통 결과

모든 도구는 `content`(글 하나, `screenshot`은 사진 하나 더)와 `structuredContent`를 함께 준다. `outputSchema`도 적는다.

```ts
type ToolStatus = 'ok' | 'needs_user' | 'refused' | 'blocked' | 'error';

interface ToolOutcome {
  status: ToolStatus;
  /** 이유 코드. ok면 없다. 03의 5절 목록 */
  reason?: ReasonCode;
  space?: { id: string; name: string };
  url?: string;
  title?: string;
  /** AI가 사용자에게 그대로 전할 문장. needs_user·blocked·refused일 때 */
  say?: string;
  /** 도구별 칸 */
  data?: Record<string, unknown>;
}
```

- `isError`는 `error`일 때만 붙인다. `needs_user`, `refused`, `blocked`는 규칙대로 된 정상 결과다.
- `content`의 첫 줄은 `상태: <status> (<reason>)`이다.

이유 코드:

| 상태 | 이유 코드 |
|---|---|
| `needs_user` | `login-needed`, `final-step`, `logout`, `waiting-for-user`, `cross-site-data` |
| `refused` | `secret-field`, `card-number-text`, `file-input`, `download`, `scheme`, `private-address`, `bad-url`, `daily-limit`, `space-limit`, `key-not-allowed`, `newline-in-text`, `text-too-long` |
| `blocked` | `captcha`, `http-status`, `rate-limit`, `site-resting` |
| `error` | `unknown-space`, `unknown-ref`, `stale-ref`, `window-closed`, `timeout`, `profile-in-use`, `no-display`, `browser-not-installed`, `screenshot-mask-failed`, `internal` |

### 4-2. `read_page` 자료

```ts
interface PageElement {
  ref: string;              // 'e3'
  kind: 'link' | 'button' | 'input' | 'select' | 'textarea' | 'other';
  text: string;             // 보이는 글자, 200자까지
  field?: 'text' | 'email' | 'tel' | 'date' | 'number' | 'search' | 'checkbox' | 'radio' | 'secret' | 'file' | 'other';
  value?: string;           // 비밀 칸이면 '가림'. 그 밖은 지금 값 200자까지
  href?: string;            // 링크. 질의는 그대로 둔다
  flags: ('final-step' | 'secret' | 'login-form' | 'disabled')[];
}
```

글은 `maxChars`까지 자른다. 요소는 300개까지. 넘으면 `data.truncated`에 적는다.

### 4-3. 요소 번호

- `read_page`가 `INSPECT_JS`로 보이는 요소 목록을 만든다. 순서대로 `e1`, `e2` …를 붙인다.
- 공간은 마지막 목록의 지문(주소, 태그, 글자, `name`, `id`)을 기억한다.
- `click`, `type`, `press_key`는 목록을 다시 만든다. 같은 번호의 지문이 같을 때만 그 요소를 쓴다. 다르면 `stale-ref`.
- 페이지의 DOM에 표시를 심지 않는다. 사이트가 알아챌 흔적을 남기지 않기 위해서다.
- 누를 때는 요소를 화면 안으로 옮긴 뒤 가운데 좌표를 누른다. 누르기 직전 그 좌표의 요소(`elementAt`)가 같은지 다시 본다.

## 5. 브라우저

- `chromium.launchPersistentContext(profileDir, { headless, viewport: null 또는 1280×800, acceptDownloads: false, locale: 'ko-KR', serviceWorkers: 'block', args: 막는 인자 })`. 막는 인자는 5-1절 9에 있다.
- 브라우저는 처음 `space_open`에서 띄운다. 프로세스 시작 때 띄우지 않는다.
- 공간 하나 = 페이지 하나 = 창 하나. 영구 프로필 문맥의 `newPage()`는 새 창을 연다. 두 페이지의 CDP `Browser.getWindowForTarget` 창 번호가 다르다(BT07, 2026-12-15, Playwright 1.63.0, 창 숨김 모드에서 확인. `test/browser/manager.test.ts`). 그래서 CDP로 창을 따로 열지 않는다. 창이 보이는 모드는 이 환경에 화면이 없어 확인하지 못했다. BT16에서 사람이 본다. 브라우저를 띄울 때 생기는 빈 페이지는 첫 공간이 쓴다.
- 창 제목 앞에 공간 이름을 붙인다. 페이지가 제목을 바꿔도 다시 붙인다(`document.title` 감시는 하지 않고, 동작이 끝날 때마다 붙인다).
- 팝업(`page.on('popup')`)은 닫지 않는다. 그 공간의 지금 페이지로 삼는다. 팝업이 닫히면 원래 페이지로 돌아간다. 로그인 창이 팝업으로 뜨는 사이트가 있어서다.
- 내려받기는 받지 않는다. 파일 고르기 창(`filechooser`)은 열리면 바로 닫는다.
- 사이트의 알림 창(`alert`·`confirm`·`prompt`). AI 동작 중에 뜬 창은 닫는다. 확인을 누르지 않는다(`confirm`이면 취소다). 사람이 쓰는 중에 뜬 창은 창이 보일 때 사람에게 둔다. 그동안 페이지 스크립트가 멈추므로, AI 도구가 그 공간을 부르면 `needs_user`, `waiting-for-user`와 "창에 뜬 알림 창에 답해 주세요"를 준다. 창을 숨기면 볼 사람이 없어 닫는다(BT11, 2026-12-15). 창이 보이는 모드는 BT16에서 사람이 본다.
- 브라우저 정보를 꾸미지 않는다. `navigator.webdriver`를 숨기거나, 자동화 표시를 지우는 인자를 넣지 않는다. 바깥 프록시를 쓰지 않는다. 우리가 띄운 막는 프록시만 쓴다(5-1절 9).
- 사용자가 창을 닫으면 `page.on('close')`로 공간을 "닫힘"으로 바꾼다. 문맥이 닫히면(브라우저 전체를 닫음) 모든 공간을 닫힘으로 바꾸고, 다음 `space_open`에서 다시 띄운다.
- 프로세스가 끝날 때(표준 입력이 닫힘, SIGINT, SIGTERM) 문맥을 닫는다. 쿠키가 프로필에 쓰인다.

### 5-1. 요청 검사(`network.ts`)

문맥 전체에 `context.route('**/*')`를 건다.

1. 모든 요청(문서, 그림, 스크립트, fetch): 주소 검사로 내부망·스킴을 본다. 이름 풀이 결과도 본다(30초 기억). 걸리면 끊는다. 사람이 연 요청도 같다.
2. 바깥 네트워크로 보낼 때는 브라우저가 아니라 서버가 직접 가져와 답한다(`pinned-fetch.ts`). 1에서 확인한 IP로만 잇고 이름을 다시 풀지 않는다. 그사이 이름의 답이 내부망 IP로 바뀌는 일(DNS rebinding)을 막기 위해서다. 인증서와 SNI는 원래 이름으로 본다. 이은 뒤 상대 주소가 그 IP인지, 내부망이 아닌지 한 번 더 본다. 쿠키는 브라우저 문맥에서 꺼내 붙이고, 다른 사이트에서 보낸 요청이면 SameSite를 따른다. `route.continue()`와 `route.fetch()`는 쓰지 않는다.
3. 넘기기(3xx)는 서버가 넘길 곳마다 1을 다시 하며 따라간다. 같은 출처 안에서만 따라가서 끝 응답으로 답한다. 다른 출처로 넘기면 남의 응답을 처음 주소의 내용으로 주지 않는다. 문서 요청은 넘길 곳을 검사한 뒤 그곳으로 옮기는 짧은 페이지로 답한다. 브라우저가 새로 요청하므로 다음 요청도 이 검사를 다시 거친다. 그 밖의 요청(fetch, 그림, 스크립트)은 끊는다. `route.fulfill`로 3xx를 주면 다음 요청을 가로채지 못해 쓰지 않는다(2026-12-15 확인).
4. AI 동작 중(`navigate`, `click`, `type`, `press_key`가 도는 동안)인 공간의 페이지에서 나온 문서 요청과 GET이 아닌 요청은 마지막 단계 주소 검사를 더 한다. 걸리면 끊고 그 동작 결과를 `needs_user`로 바꾼다. 글자 없는 아이콘 버튼을 누른 동작이면 GET이 아닌 요청을 모두 끊는다.
5. AI 동작이 끝난 뒤에도 10초 동안 4의 마지막 단계 주소 검사를 계속한다. 페이지가 `setTimeout`으로 늦게 보내는 결제 요청을 막기 위해서다. 사람이 그 창에서 직접 누르거나 치면 바로 끝낸다. 사람 입력은 미리 넣는 스크립트가 `isTrusted` 이벤트만 숨긴 바인딩으로 알린다. 바인딩은 전역에서 지워 페이지 스크립트가 부를 수 없다. 이때 끊은 요청은 다음 도구 결과에 `needs_user`, `final-step`, `data.lateFinalStep`으로 알린다.
6. AI 동작 중인 공간의 탭 문서 요청은 사이트 간격(속도 제한기)을 거친다. 사람이 연 이동은 세지 않는다.
7. 웹소켓은 서버가 잇는다(D16, 2026-12-15). 페이지 쪽은 `page.routeWebSocket`으로 받는다. 바깥 쪽은 서버가 `ws` 패키지로 잇는다(`websocket.ts`). 글은 서버가 양쪽으로 옮긴다. Playwright의 `connectToServer`는 쓰지 않는다. 브라우저가 이름을 다시 풀기 때문이다.
   - 주소는 `ws`, `wss`만 받는다. 1의 주소 검사와 이름 풀이 검사를 똑같이 한다.
   - 확인한 IP로 바로 잇는다. 이름을 다시 풀지 않는다. 이은 뒤 상대 주소가 그 IP인지, 내부망이 아닌지 다시 본다. 아니면 핸드셰이크를 보내기 전에 끊는다. 넘기기는 따라가지 않는다.
   - 쉬는 사이트로는 잇지 않는다. AI 동작 중에 연 웹소켓은 6의 사이트 간격을 거치고 하루 수에 센다. 사람이 연 것은 세지 않는다.
   - 핸드셰이크에는 탭 주소의 출처와 브라우저 이름(User-Agent)을 붙인다. Playwright가 웹소켓을 연 틀을 알려 주지 않아서다. 쿠키는 탭 안의 틀이 모두 같은 사이트일 때만 붙인다. 다른 사이트의 틀이 탭 출처를 빌려 로그인 웹소켓을 열지 못하게 하려는 것이다. 다른 사이트로 가는 웹소켓에는 SameSite=None 쿠키만 붙인다.
   - 페이지가 보내는 글에 다른 사이트에서 읽은 값(5-2절 "다른 사이트로 흘려보내기")이 있으면 그 글을 버린다. 그 공간의 다음 도구 결과를 `needs_user`, `cross-site-data`로 바꾸고 `data.socketDropped`에 웹소켓 주소를 넣는다. 글 내용은 결과에도 기록에도 남기지 않는다. 바이너리 글도 글자로 풀어 본다.
   - 공간이 맡은 페이지마다 이 처리를 건다. 공간이 맡기 전에 연 웹소켓(팝업이 뜨자마자 연 것)은 끊는다.
   - 페이지 스크립트가 Playwright 흉내 웹소켓의 직접 잇기 함수(`_apiConnect`, `_apiPassThrough`)를 부르지 못하게 막는다. 부르면 브라우저가 검사 없이 잇는다.
   - 가짜 사이트 모드에서는 `TestDeps.socketHandler`의 가짜 서버와 잇는다. 없는 주소는 끊는다. 바깥으로 나가지 않는다.
8. 가짜 사이트 모드(`routes`나 `siteHandler`를 받으면)에서는 대응표에 있는 것만 답하고 나머지는 끊는다. 바깥으로 나가지 않는다. 넘기기 규칙(3)은 같다.
9. 요청 가로채기를 거치지 않는 연결은 모두 막는다(D17, G15, 2026-12-15). `blocking-proxy.ts`.
   - 거치지 않는 것: 워커(전용·공유)의 웹소켓, 공유 워커의 fetch, 브라우저 자체의 요청. WebRTC는 UDP로 바로 나간다. 모두 2026-12-15에 확인했다(`test/browser/worker-socket.test.ts`).
   - 브라우저를 띄울 때 127.0.0.1의 빈 포트에 막는 프록시를 띄운다. 브라우저는 이 프록시로만 나간다(`--proxy-server`). 루프백 주소도 프록시를 거친다(`--proxy-bypass-list=<-loopback>`). Chromium은 기본으로 루프백을 프록시 없이 잇기 때문이다.
   - 막는 프록시는 받은 것을 모두 거절한다. 어디로도 잇지 않고 이름도 풀지 않는다. CONNECT(웹소켓, https)와 보통 요청 모두 403으로 답하고 끊는다. 공개 주소로 가는 워커 웹소켓도 막는다. 그래서 워커 웹소켓에는 읽은 값 검사가 필요 없다.
   - 페이지 요청은 1~8이 서버에서 답하고, 페이지 웹소켓은 7이 서버에서 잇는다. 둘 다 이 프록시로 오지 않는다. 그래서 막는 프록시로 오는 것은 모두 검사를 건너뛴 것이다.
   - 프록시를 거치지 않는 UDP를 끈다. 전체 Chromium은 `--webrtc-ip-handling-policy=disable_non_proxied_udp`만, 창 숨김 브라우저(headless shell)는 `--force-webrtc-ip-handling-policy=disable_non_proxied_udp`만 따른다(2026-12-15, Chromium 158에서 확인). 둘 다 넣는다. WebRTC는 UDP 후보를 모으지 않고, TCP는 막는 프록시가 거절한다. WebTransport는 프록시가 있을 때와 없을 때 모두 UDP를 보내지 않았다. 시험이 이것을 지킨다.
   - 인자는 Playwright의 `proxy` 칸이 아니라 `args`로 넣는다. `proxy` 칸은 환경 변수(`PLAYWRIGHT_DISABLE_FORCED_CHROMIUM_PROXIED_LOOPBACK`)로 루프백 거치기를 끌 수 있어서다.
   - 끄는 설정은 없다. 인자, 환경 변수, `TestDeps` 어디로도 바꿀 수 없다. 시험이 지킨다(`test/override.test.ts`).

AI 동작 중인지는 공간마다 표시한다. 동작이 끝나고 페이지가 가라앉을 때(워커의 `settle`과 같은 방식) 표시를 내린다.

시험에서는 `TestDeps.upstream`으로 바깥 가져오기를 바꾸거나, 127.0.0.1에 작은 서버를 띄우고 `TestDeps.isPrivateAddress`로 그 주소만 바깥 주소처럼 본다. 둘 다 코드로만 넣는다. 웹소켓 시험도 같다(`test/browser/websocket-real.test.ts`). 이 바꿔치기는 실행 진입점과 인자·환경 변수로 넣을 수 없다. 시험이 지킨다(`test/override.test.ts`). 막는 프록시는 이 바꿔치기를 쓰지 않는다. 127.0.0.1을 바깥 주소로 보는 시험에서도 워커 웹소켓은 거절된다.

### 5-2. 판단

- **로그인 화면**: 보이는 비밀번호 칸이 있다. 또는 주소가 로그인 목록이다. 또는 응답 코드가 401이다.
- **보안 문자·차단**: `detectBlock`을 쓴다. 단, 로그인 결과(`login-wall`)는 MCP에서 `needs_user`로 바꾼다.
- **비밀 칸**(`classifyField`): `type=password`, `autocomplete`가 `current-password`·`new-password`·`one-time-code`·`cc-*`, 이름·id·placeholder·라벨에 `password`·`passwd`·`pw`·`otp`·`card`·`cvc`·`cvv`·`cvn`·`비밀번호`·`카드`·`인증번호`·`보안코드`·`유효기간`·`암호`·`비번`·`핀번호`·`주민등록번호`. 낱말 전체가 `pwd`·`pass`·`secret`·`pin`·`expiry`·`authcode`·`smscode`인 것, `pw`·`pwd`·`passwd`·`password`로 끝나는 낱말(`userpw`, `loginPwd`), 인증 낱말과 번호 낱말이 함께 있는 것(`auth_no`, `SMS 코드`). `code`·`코드` 칸은 쿠폰·우편·국가·할인 같은 말이 함께 없으면 비밀 칸이다. 판단이 서지 않는 숨긴 칸(`type=hidden`)은 비밀 칸으로 본다. 이메일·전화는 비밀 칸이 아니다(워커는 여전히 막는다).
  - 한 번이라도 `type=password`였던 칸은 지금 글 칸이어도 비밀 칸이다(비밀번호 보기 버튼). 미리 넣는 스크립트가 처음 볼 때 기억한다. DOM에 표시를 심지 않는다.
  - 네 칸으로 나눈 카드 번호: 폼 안에서 잇달아 나오는 `maxlength=4` 칸 셋 이상, 또는 이름이 같은 앞말에 1~4가 붙은 칸 넷. 각 칸이 비밀 칸이고 카드 칸이다. 전화번호 세 칸(3·4·4)은 걸리지 않는다.
- **카드 번호 글**: 숫자 13~19자리이고 Luhn 검사가 맞는 것. 사이에 공백(세 칸까지)·`-`·`.`을 허용한다. 전각 숫자도 본다.
- **인증번호 글**: "인증번호", "인증 코드", "확인 코드", "보안코드", "코드", "OTP", "passcode", "code", "verification code", "security code" 뒤 20자 안의 4~8자리 숫자. 쿠폰·우편·국가 코드처럼 앞에 붙은 말이 있으면 보지 않는다. "482913 is your verification code", "482913은 인증번호"처럼 숫자가 앞에 와도 가린다. 전각 숫자도 본다.
- **사진의 글**: 위 두 판단에 걸리는 글을 가진 요소와 보통 칸 값을 그 요소째 덮는다. 그림·캔버스 속 글은 덮지 못한다.
- **마지막 단계**(`checkFinalStep`): 02의 B-F13. 말 찾기는 워커의 방식을 따른다(한글은 띄어쓰기를 지우고, 영문은 낱말 단위). 2026-12-15 보안 검토 뒤 더한 것:
  - 말: 예약하기, 예약 신청, 신청하기, 작성하기, 작성 완료, 올리기, 댓글 달기, 답글 달기, 공유하기, Reserve, Book, Reply, Post comment, Submit order, Sign up, Create account, Subscribe, Donate.
  - 글 전체가 그 말일 때만: 예약, 신청, 작성(예약 안내, 신청 방법은 거짓).
  - Confirm, Apply, Share는 GET 폼(검색·거르기)을 보낼 때만 뺀다. 완료는 GET이 아닌 폼을 보낼 때만 본다.
  - GET이 아닌 요청과 폼: `reserv`·`book`·`comment`·`review`·`reply`·`approv`·`confirm` 마디가 경로 끝이거나 뒤에 `new`·`create`·`submit` 같은 마디나 숫자만 올 때. `/reserve/step2` 같은 여러 단계 폼의 중간은 거짓이다. `graphql`은 GET이 아니면 모두 마지막 단계다.
  - 글자 없는 아이콘 버튼: GET이 아닌 폼을 보내면 마지막 단계. 폼 밖이면 누른 동작 동안 GET이 아닌 요청을 모두 끊는다.
  - 잘못 멈추는 일이 늘었다. 거르기 버튼의 Confirm, GraphQL로 읽기만 하는 사이트, 아이콘 좋아요 버튼, 책갈피(`/bookmark`) 저장도 사람에게 넘긴다.
- **다른 사이트로 흘려보내기**: `read_page`가 준 글·요소 값·주소에서 눈에 띄는 값(숫자가 든 8자 넘는 낱말, 이메일)을 나온 사이트(등록 도메인)와 함께 공간마다 기억한다(5,000개까지). 날짜와 10자리 안 되는 숫자는 고르지 않는다. `navigate` 주소나 `type` 글에 다른 사이트에서 읽은 값이 있으면 `needs_user`, `cross-site-data`. `type`은 지금 페이지와 폼을 보낼 곳의 사이트를 함께 본다. 사용자가 준 값이 우연히 앞 사이트에도 보였다면 잘못 멈춘다.
- **누르기 직전 바꿔치기**: 누르는 동안만 창에 지킴을 건다. 우리 누르기 이벤트가 확인한 요소(또는 그 속)가 아닌 곳에 닿으면 기본 동작과 페이지 처리기를 막고 `stale-ref`로 알린다.

### 5-3. 남는 위험

2026-12-15 보안 검토 뒤에도 막지 못하는 것이다. 08의 "보안 검토 수정"에도 적었다.

| 무엇 | 왜 남는가 | 지금 하는 것 |
|---|---|---|
| 값을 바꿔 다른 사이트로 보내기 | 인코딩, 나눠 쓰기, 일부만 쓰기는 글 비교로 찾을 수 없다 | 그대로 보낼 때만 `cross-site-data`. 도구 설명으로 AI에게도 지키게 한다 |
| 목록에 없는 마지막 단계 말·주소 | 말·주소 목록 방식이다 | 아이콘 버튼과 늦은 요청은 따로 막는다. 사람이 마지막 버튼을 누르는 규칙을 도구 설명에도 적는다 |
| 웹소켓 글에 값을 바꿔 담아 내보내기 | 인코딩, 압축, 암호화, 나눠 보내기는 글 비교로 찾을 수 없다. 웹소켓은 글이 계속 오가므로 조금씩 나눠 보내기 쉽다 | 읽은 값이 그대로 든 글만 버린다 |
| 웹소켓의 출처와 쿠키 | 웹소켓을 연 틀을 알 수 없어 출처를 탭 주소의 것으로 보낸다 | 다른 사이트의 틀이 있으면 쿠키를 붙이지 않는다. 그런 사이트의 로그인 웹소켓은 안 될 수 있다 |
| 팝업이 뜨자마자 여는 웹소켓 | 공간이 팝업을 맡기 전에 열린다 | 끊는다. 그 기능은 안 될 수 있다 |
| 서버가 잇는 웹소켓의 차이 | Node의 인증서 목록을 쓴다. 글 하나는 16MB까지 | 인증서 목록이 다른 사이트는 잇지 못할 수 있다 |
| 워커로 도는 사이트 기능 | 워커의 웹소켓과 공유 워커의 fetch는 막는 프록시가 모두 거절한다(5-1절 9) | 그런 실시간 기능은 안 된다. 사용자가 받아들였다(D17) |
| WebRTC | 프록시를 거치지 않는 UDP를 끄고, TCP는 막는 프록시가 거절한다 | 화상 통화 같은 브라우저끼리 잇는 기능은 안 된다 |
| DNS 미리 풀기 | 이름만 풀고 잇지는 않는다. 프록시를 쓰면 Chromium은 요청 때 이름을 풀지 않는다 | 2026-12-15 net log로 손으로 봤다. 미리 풀기가 없었다(창 숨김 브라우저는 프록시가 있을 때와 없을 때, 전체 Chromium은 있을 때). 자동 시험은 없다 |
| 미리 잇기(`preconnect`) | 막는 프록시로만 나갈 수 있다 | 시험은 대상 서버에 연결이 없음을 본다. 이 Chromium은 프록시가 없을 때도 미리 잇지 않아, 막는 프록시가 거절하는 모습은 보지 못했다 |
| 막는 프록시 포트 | 127.0.0.1에서 듣는다. 이 컴퓨터의 다른 프로그램도 닿는다 | 모두 거절하고 어디로도 잇지 않으므로 쓸모가 없다 |
| 브라우저 자체의 바깥 요청 | 막는 프록시가 거절한다. 전체 Chromium이 계정 서버로 잇으려는 것을 거절하는 것을 봤다 | 브라우저 계정 로그인·동기화는 안 된다 |
| 다른 틀(iframe)이 다른 프로세스일 때의 사람 입력 알림 순서 | 바인딩 알림과 요청이 다른 연결로 온다 | 알림이 늦으면 사람이 누른 요청을 잘못 끊을 수 있다. 사람이 다시 누르면 간다 |
| 그림자 DOM 안에서 비밀번호였다가 바뀐 칸 | 미리 넣는 스크립트가 그림자 DOM 속 바뀜을 보지 않는다 | 지금 `type=password`인 칸은 사진에서 늘 덮는다 |
| 그림·캔버스 속 카드 번호·인증번호 | 글이 아니다 | 사진에서 덮지 못한다 |
| 다른 출처로 넘기는 하위 요청 | 남의 응답을 읽게 되므로 끊는다 | 넘기기로 받는 그림·스크립트가 안 뜨는 사이트가 있을 수 있다 |
| 서버 가져오기의 차이 | Node의 인증서 목록을 쓴다(Playwright `route.fetch`와 같음). HTTP/1.1만 쓴다. 응답은 100MB까지 | 인증서 목록이 다른 사이트는 열리지 않을 수 있다 |

## 6. 프로필과 기록 폴더

기본 위치. 운영체제가 정한 앱 자료 폴더 아래 `needed-browser`를 둔다.

| 운영체제 | 기본 위치 |
|---|---|
| macOS | `~/Library/Application Support/needed-browser/` |
| Windows | `%LOCALAPPDATA%\needed-browser\` |
| Linux | `$XDG_DATA_HOME/needed-browser/`, 없으면 `~/.local/share/needed-browser/` |

그 아래:

```
needed-browser/
  profile/         # 브라우저 프로필(로그인)
  logs/            # 작업 기록, 날짜별 .jsonl
  profile.lock     # 잠금 파일. 쓰는 프로세스 번호와 시작 시각
```

- 폴더는 처음 쓸 때 만든다. 권한은 사용자만 읽고 쓰게 한다(유닉스 `0700`).
- 잠금: 브라우저를 띄우기 전에 `profile.lock`을 만든다(`wx`). 이미 있으면 그 프로세스 번호가 살아 있는지 본다. 살아 있으면 `profile-in-use`. 죽었으면 지우고 다시 만든다.

## 7. 설정

인자가 환경 변수보다 앞선다.

| 인자 | 환경 변수 | 기본 | 범위 |
|---|---|---|---|
| `--profile-dir <경로>` | `NEEDED_BROWSER_PROFILE_DIR` | 6절 | |
| `--log-dir <경로>` | `NEEDED_BROWSER_LOG_DIR` | 6절 | |
| `--headless` | `NEEDED_BROWSER_HEADLESS=1` | 창 보임 | |
| `--max-spaces <n>` | `NEEDED_BROWSER_MAX_SPACES` | 5 | 1~10 |
| `--min-interval-ms <n>` | `NEEDED_BROWSER_MIN_INTERVAL_MS` | 3000 | 1000 이상 |
| `--daily-per-site <n>` | `NEEDED_BROWSER_DAILY_PER_SITE` | 200 | 1~500 |
| `--log-days <n>` | `NEEDED_BROWSER_LOG_DAYS` | 14 | 1~90 |

- 규칙을 끄는 설정은 없다. 모르는 인자가 오면 시작하지 않는다(표준 오류에 이유, 종료 코드 2).
- 범위를 벗어난 값도 시작하지 않는다. 몰래 고쳐 쓰지 않는다.
- 시험 전용 설정(가짜 사이트 대응표, 가짜 이름 풀이, 가짜 시계)은 인자로 받지 않는다. `createServer(deps)`에 코드로만 넣는다.

## 8. 사람에게 묻기(elicitation)

- 연결이 끝난 뒤 `server.getClientCapabilities()?.elicitation?.form`이 있으면 받는 도구로 본다. SDK 1.32.2의 형식 정의와 코드로 확인했다(BT12, 2026-12-15). 기능 이름은 `elicitation`이고 그 안에 `form`, `url` 칸이 있다. 옛 모양 `elicitation: {}`은 SDK가 초기화 때 `{ form: {} }`로 바꾼다. `url`만 알린 클라이언트는 받지 않는 것으로 본다. 고정한 SDK 판에서는 `McpServer`의 `server.server`로 부른다.
- 받으면 `server.server.elicitInput({ mode: 'form', message, requestedSchema }, { timeout })`을 보낸다. 답은 `{ action: 'accept' | 'decline' | 'cancel', content? }`다. SDK는 기다림 기본값이 60초라 `timeout`에 10분을 넘긴다. 시간이 지나면 SDK가 `McpError`(`RequestTimeout`, -32001)를 던지고 요청을 취소한다. 스키마는 `{ done: boolean }` 하나다. 제목: "창에서 마쳤습니다". 비밀번호, 카드, 인증번호 같은 값은 묻지 않는다(MCP 규약도 elicitation으로 민감한 값을 묻지 말라고 한다).
- 답: `accept`+`done: true` → `answer: done`. `accept`+`done: false` 또는 `decline` → `answer: declined`. `cancel` → `answer: cancel`.
- 10분이 지나면 `answer: no-answer`.
- 받지 않으면 묻지 않고 `needs_user`, `waiting-for-user`와 `say`를 준다.
- 답을 받은 뒤 그 공간 페이지를 다시 본다. 로그인 종류면 로그인 화면이 남았는지 `data.loggedIn`에 적는다.

## 9. 작업 기록

- `logs/YYYY-MM-DD.jsonl`, 한 줄에 한 호출.
- 칸: `at`(ISO 시각), `space`, `tool`, `site`(등록 도메인), `path`(질의·`#` 뒤 뺌, 200자까지), `status`, `reason`, `ms`(걸린 시간).
- 남기지 않는 것: `type`의 글, 페이지 글, 칸 값, 사진, 요소 글자, 질의 문자열, `ask_user`의 메시지.
- 프로세스 시작 때 `--log-days`보다 오래된 파일을 지운다.
- 진단 메시지는 표준 오류로만 쓴다. 표준 출력은 MCP 메시지 전용이다. `console.log`를 쓰지 않는다(시험으로 막는다).

## 10. 한도와 시간

| 항목 | 값 |
|---|---|
| 동시 공간 | 5(설정 1~10) |
| 페이지 열기 시간 | 30초 |
| 동작 하나 시간(이동 기다림 포함) | 30초 |
| 같은 사이트 간격 | 3초(AI 동작만) |
| 사이트 하루 페이지 | 200 |
| 막힌 사이트 쉬는 시간 | 1시간 |
| `read_page` 글 | 기본 20,000자, 최대 50,000자 |
| `read_page` 요소 | 300개 |
| 사진 | 창 크기 그대로, JPEG 품질 70 |
| `ask_user` 기다림 | 10분 |
| 기록 보관 | 14일 |
| AI 동작 뒤 마지막 단계 지켜보기 | 10초(사람이 누르면 바로 끝) |
| 공간마다 기억하는 읽은 값 | 5,000개 |
| 서버가 가져오는 응답 하나 | 100MB |
| 웹소켓 글 하나 | 16MB |
| 웹소켓 잇기 기다림 | 30초 |
| 요청 가로채기를 거치지 않는 연결 | 모두 거절(워커 웹소켓, 공유 워커 fetch, WebRTC UDP) |

## 11. 시험

- 실제 웹 사이트에 접속하지 않는다. 가짜 사이트는 `.test` 주소이고 Playwright 요청 가로채기(5-1절 6)로 답한다.
- 가짜 사이트 묶음(`apps/browser-mcp/test/sites/`):

| 호스트 | 내용 |
|---|---|
| `shop.example.test` | 첫 화면, 예약 안내, 예약 폼(날짜·이름·전화), [예약 확정] 버튼, 완료 페이지. 로그인해야 예약 폼이 열린다. 누르면 스크립트가 마지막 단계 주소로 옮기는 페이지(`/auto-final`) |
| `shop.example.test/login` | 아이디·비밀번호 폼. 맞으면 쿠키를 심는다 |
| `pay.example.test` | 카드 번호·유효기간·CVC 칸, 글자가 "다음"인 보내기 버튼(카드 칸이 있어 마지막 단계) |
| `otp.example.test` | 인증번호 칸, 글 속 "인증번호 482913" |
| `captcha.example.test` | 보안 문자 화면 |
| `hidden.example.test` | 흰 글씨·화면 밖에 숨긴 지시 |
| `redirect.example.test` | `127.0.0.1`로 넘기는 302 |
| `board.example.test` | 글쓰기 폼과 [게시] 버튼, 폼 action이 `/post/submit` |
| `popup.example.test` | 로그인 창을 팝업으로 여는 버튼 |

- MCP 시험은 SDK의 `InMemoryTransport.createLinkedPair()`와 `Client`로 한다. elicitation을 받는 클라이언트와 받지 않는 클라이언트를 둘 다 만든다.
- 비밀값 시험: 시험 코드가 사용자처럼 비밀번호 칸과 카드 칸에 고유한 값(예: `PW-7f3a9c`, `4111 1111 1111 1111`)을 채운다. 그 뒤 모든 도구를 부르고, 모든 결과의 글·구조 자료와 기록 파일 전체에서 그 값이 나오지 않는지 본다. 사진은 덮은 상자 자리의 픽셀이 모두 덮개 색인지 본다.
- 시험에서는 `headless: true`, 임시 프로필 폴더를 쓴다.
- stdio 시험: 빌드한 `dist/index.js`를 SDK의 `StdioClientTransport`로 띄우고 도구 목록을 받는다. 표준 출력의 모든 줄이 JSON-RPC인지 본다.
- `route.fulfill`로 심은 쿠키는 만료 시각(`Max-Age`·`Expires`)이 있으면 영구 프로필에 남아 다시 띄운 뒤에도 보인다. 만료 시각이 없는 세션 쿠키는 남지 않는다(BT07, 2026-12-15 확인). 그래서 가짜 로그인은 `Set-Cookie: session=fake; Path=/; Max-Age=86400`을 심는다. 실제 사이트의 "로그인 유지"와 같은 모양이다.

## 12. 실행 명령

```bash
# 한 번만: 브라우저 받기
npx playwright install chromium

# 빌드
npm run build --workspace @needed/browser-mcp

# Claude Code에 붙이기
claude mcp add needed-browser -- node <저장소>/apps/browser-mcp/dist/index.js
```

Codex는 `~/.codex/config.toml`에 적는다.

```toml
[mcp_servers.needed-browser]
command = "node"
args = ["<저장소>/apps/browser-mcp/dist/index.js"]
```

**[확인 필요]** Codex의 `config.toml` 모양과 `codex mcp add` 명령. BT14 때(2026-12-15) 이 환경에 Codex가 없고 바깥 문서도 볼 수 없어 확인하지 못했다. 안내문에는 `config.toml` 방식만 넣고 "아직 확인하지 못했다"고 적었다. BT16에서 사람 컴퓨터의 `codex mcp --help`로 확인한다.

Claude Code의 `claude mcp add [options] <name> <commandOrUrl> [args...]` 모양과 `--scope user`는 이 환경의 `claude mcp add --help`로 확인했다(BT14).

npm에 올려 `npx needed-browser`로 부르는 것은 외부 공개라 사람이 정한다(05의 9절). 그 전에는 저장소 경로로 부른다.

## 13. 제약

- 공개 저장소다. 가짜 사이트와 시험에 실제 회사·장비 이름, 계정, 키를 쓰지 않는다.
- 화면이 없는 컴퓨터(서버)에서는 창을 띄울 수 없다. `--headless`로만 돈다. 그때는 사람이 로그인할 수 없다.
- 한 프로필은 한 프로세스만 쓴다. AI 도구 둘이 동시에 쓰려면 프로필 폴더를 따로 준다.
- 사람이 AI 공간 창에서 직접 하는 일(로그인, 마지막 버튼)은 MCP가 막지 않는다. 내부망 막기만 예외다.
- 마지막 단계 판단은 말·주소 목록 방식이다. 목록에 없는 표현은 놓칠 수 있다. 도구 설명으로 AI에게도 지키게 해 두 겹으로 막는다.
- 막지 못하는 것은 5-3절에 모았다.
