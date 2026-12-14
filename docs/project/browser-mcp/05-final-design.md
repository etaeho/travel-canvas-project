# 웹 제어 MCP 최종 설계문서

앞 문서: `01-planning.md`, `02-features.md`, `03-dialog.md`, `04-tech-spec.md`

읽는 사람: 개발단위를 나누고 구현하는 세션, 검수자, 승인하는 사용자.

01~04를 합쳐 고정한 기준이다. 사용자가 2026-12-15 대화에서 설계를 승인했다(D15). 이 문서의 목표, 제약, 완료 기준 안에서는 세부를 에이전트가 정한다. 범위를 벗어나면 다시 묻는다.

## 1. 목표와 범위

**목표.** 여러 AI 도구가 부르는 MCP 서버를 만든다. 사용자 컴퓨터에 AI 전용 브라우저 창을 띄우고, AI가 그 창에서 웹 일을 한다. 로그인은 사람이 그 창에서 한 번 하고, 마지막 버튼은 사람이 누른다.

**범위 안.**

- 도구 11개(B-F01~B-F11), 끌 수 없는 규칙 넷(B-F12~B-F15), 로그인 유지, 로컬 작업 기록, 명령 한 줄 설치(B-F16~B-F18).
- 안전 코드를 공유 패키지 `packages/browser-core`로 옮기는 일. 워커 시험은 계속 통과해야 한다.
- 가짜 사이트로 하는 자동 시험 전부.

**범위 밖.**

- 데스크톱 앱 묶음(B-F19)은 나중 단위(BT15)다. 이번 완료 기준에 넣지 않는다.
- HTTP 전송, 원격 접속, 여러 컴퓨터.
- 사용자의 평소 브라우저를 쓰는 일.
- 니디드 서버가 이 MCP를 직접 부르는 일. 니디드는 사용자의 AI 도구를 거쳐 쓴다.
- 후기 자동 게시, 보안 문자 풀기, 파일 올리기·내려받기.

## 2. 데이터 모델

### 2-1. 설정

```ts
interface Config {
  profileDir: string;        // 브라우저 프로필
  logDir: string;            // 작업 기록
  lockFile: string;          // 프로필 잠금
  headless: boolean;         // 기본 false
  maxSpaces: number;         // 기본 5, 1~10
  minIntervalMs: number;     // 기본 3000, 1000 이상
  dailyPerSite: number;      // 기본 200, 1~500
  logDays: number;           // 기본 14, 1~90
}

/** 시험에서만 코드로 넣는 것. 인자·환경 변수로는 받지 않는다 */
interface TestDeps {
  routes?: RouteTable;       // 가짜 사이트. 주면 바깥으로 나가지 않는다
  resolve?: Resolve;         // 가짜 이름 풀이
  now?: () => number;        // 가짜 시계
  sleep?: (ms: number) => Promise<void>;
  askTimeoutMs?: number;
}
```

### 2-2. 공간

```ts
type SpaceState = 'open' | 'closed-by-user' | 'closed';

interface Space {
  id: string;                // 's1', 's2' … 프로세스 안에서 늘기만 한다
  name: string;              // 창 제목 앞에 붙는 이름
  state: SpaceState;
  page: Page;                // 지금 페이지(팝업이면 팝업)
  rootPage: Page;            // 처음 연 페이지
  createdAt: number;
  lastUsedAt: number;
  /** AI 동작이 도는 중인가. 마지막 단계 요청 검사와 사이트 간격에 쓴다 */
  aiActing: boolean;
  /** 마지막 read_page의 요소 지문. 요소 번호 → 지문 */
  refs: { url: string; items: Map<string, ElementFingerprint> } | null;
  /** AI 동작 중 끊은 마지막 단계 요청. 동작 결과에 넣고 비운다 */
  finalStepHits: string[];
  /** 같은 동작이 거부된 횟수. 03의 5절 */
  repeatedRefusals: { key: string; count: number } | null;
}

interface ElementFingerprint {
  tag: string;
  text: string;
  name: string | null;
  id: string | null;
  type: string | null;
}
```

### 2-3. 도구 결과

04의 4-1절 `ToolOutcome`, 4-2절 `PageElement`를 그대로 쓴다.

```ts
type AskAnswer = 'done' | 'declined' | 'cancel' | 'no-answer';

interface AskResult {
  answer: AskAnswer | null;      // elicitation이 없으면 null
  loggedIn?: boolean;            // kind가 login일 때
  url: string;
}
```

### 2-4. 작업 기록 한 줄

```ts
interface WorkLogLine {
  at: string;                    // ISO 시각
  space: string | null;
  tool: string;
  site: string | null;           // 등록 도메인
  path: string | null;           // 질의·# 뒤를 뺀 경로, 200자까지
  status: ToolStatus;
  reason: ReasonCode | null;
  ms: number;
}
```

### 2-5. 공유 패키지가 내보내는 것

```ts
// packages/browser-core
checkUrl(url): UrlCheck                         // 워커 동작 그대로
classifyUrl(url): UrlClass                      // 'ok'|'login'|'signup'|'logout'|'final-step' 또는 거부 이유
isFinalStepPath(path, { strict }): boolean      // strict=false면 짧은 마디(pay, order)도 본다
isPrivateAddress(ip): boolean
checkResolvedHost(host, resolve): Promise<UrlCheck>
detectBlock(input): BlockResult                 // 워커 동작 그대로
createRateLimiter(options): RateLimiter; siteOf(host): string
fetchFollowingRedirects(url, deps)
findRoute, resolveRoute; type RouteTable, RouteResponse
VISIBLE_TEXT_JS, INSPECT_JS
type InputInfo, FormInfo, ElementInfo
classifyField(input): 'secret' | 'email' | 'tel' | 'search' | 'file' | 'other'
findWord(text, words): string | null
FINAL_STEP_WORDS; checkFinalStep(el): { final: false } | { final: true; why: string }
looksLikeCardNumber(text): boolean
maskSecretText(text): string
type BlockReason
```

## 3. 구조

```
 사용자 ─────────────────────────────── 창을 보고, 로그인하고, 마지막 버튼을 누른다
   │                                              ▲
   ▼                                              │
 AI 도구 (Claude Code, Codex …)                   │
   │  MCP · 표준 입출력                           │
   ▼                                              │
 apps/browser-mcp ───────────────────────────────┐│
 │ server.ts     도구 11개 등록, 결과 모양 통일    ││
 │ tools/*       입력 검사(zod) → 처리 호출        ││
 │ ask/          elicitation 또는 대기 결과        ││
 │ actions/      navigate·click·type·press_key    ││
 │ page/         read_page, screenshot(가림)      ││
 │ log/          작업 기록(로컬 파일만)            ││
 │ browser/                                       ││
 │   manager.ts  영구 프로필로 띄우기, 공간 관리   ││
 │   network.ts  모든 요청 검사 ◀─ 끌 수 없음     ││
 │   space.ts    요소 번호, AI 동작 표시           ││
 └──────────┬─────────────────────────────────────┘│
            │ 기댄다                                │
            ▼                                       │
 packages/browser-core  (주소·내부망·차단·간격·     │
            ▲            비밀 칸·마지막 단계·스크립트)│
            │ 기댄다                                │
 apps/worker (웹 에이전트, 서버)                    │
                                                    │
 Playwright Chromium ── 영구 프로필 폴더 ── 창 s1, s2, s3 …
```

- `apps/browser-mcp`는 `@needed/browser-core`, `@modelcontextprotocol/sdk`, `playwright`, `zod`에만 기댄다.
- 규칙 검사는 두 층이다. 도구 처리(동작 전에 대상 요소·주소·글을 본다)와 요청 검사(브라우저가 실제로 보내는 요청을 본다). 앞이 놓쳐도 뒤가 막는다.

## 4. 흐름

### 4-1. 도구 호출 하나

1. SDK가 입력 스키마로 검사한다. 틀리면 SDK의 입력 오류.
2. 공간을 찾는다. 없으면 `unknown-space`. 닫혔으면 `window-closed`.
3. 동작 도구면 `space.aiActing = true`.
4. 처리(4-2~4-8).
5. 동작이 끝나고 페이지가 가라앉으면 `aiActing = false`. 그동안 끊은 마지막 단계 요청이 있으면 결과를 `needs_user`, `final-step`으로 바꾼다.
6. 차단 판단(`navigate`, `click`, `press_key`, `read_page`). 보안 문자면 사이트를 쉬게 하고 `blocked`.
7. 결과를 `ToolOutcome`으로 만들고 글을 붙인다. 모든 글과 구조 자료를 `maskSecretText`로 한 번 더 거른다.
8. 작업 기록 한 줄.
9. `lastUsedAt`을 고친다.

### 4-2. `navigate`

1. `classifyUrl`. 거부 이유면 `refused`. `logout`이면 `needs_user`. `final-step`(긴 경로만)이면 `needs_user`.
2. 사이트가 쉬는 중이면 `blocked`, `site-resting`.
3. `page.goto`. 탭 문서 요청은 요청 검사(5-1)에서 사이트 간격을 기다리고, 내부망·넘기기를 본다.
4. 끝난 페이지에서 로그인 화면이면 `needs_user`, `login-needed`.

### 4-3. `click`

1. 요소 목록을 다시 만들고 지문을 맞춘다. 다르면 `stale-ref`.
2. `checkFinalStep(el)`: 버튼 말, 폼 action(짧은 마디 포함), 링크 주소(긴 경로), 카드 칸이 있는 폼의 보내기. 맞으면 `needs_user`, `final-step`, 누르지 않는다.
3. 로그인 폼(비밀번호 칸이 있는 폼)의 보내기면 `needs_user`, `login-needed`.
4. 링크면 `classifyUrl`. 거부 이유면 `refused`.
5. 화면 안으로 옮기고, 가운데 좌표의 요소가 같은지 다시 본 뒤 누른다.
6. 가라앉을 때까지 기다린다. 팝업이 열렸으면 `space.page`를 팝업으로 바꾸고 `data.popup = true`.
7. 로그인 화면으로 바뀌었으면 `needs_user`, `login-needed`.

### 4-4. `type`

1. 줄바꿈·길이 검사.
2. `looksLikeCardNumber(text)`면 `refused`, `card-number-text`.
3. 지문 맞추기. 칸이 아니면 `error`, `unknown-ref`.
4. `classifyField`가 `secret`이면 `refused`, `secret-field`. `file`이면 `refused`, `file-input`.
5. 초점을 두고 `clear`면 지운 뒤 `keyboard.type`.
6. 결과에는 글자 수만 넣는다.

### 4-5. `press_key`

1. 받는 키인지 본다.
2. `ref`가 있으면 4-4의 3과 같이 맞추고 초점을 둔다.
3. Enter·Space면 초점 요소를 본다. 버튼·링크면 4-3의 2~4. 폼 칸이면 그 폼의 기본 보내기 버튼으로 4-3의 2~3. 비밀 칸이면 `needs_user`, `login-needed`.
4. 누르고 가라앉을 때까지 기다린다.

### 4-6. `read_page`

1. `VISIBLE_TEXT_JS`로 보이는 글, `INSPECT_JS`로 요소 목록.
2. 요소마다 `classifyField`, `checkFinalStep`. 비밀 칸 값은 읽지 않는다. 스크립트가 `password` 칸과 비밀 칸의 `value`를 아예 가져오지 않게 한다(가져온 뒤 지우는 방식이 아니다).
3. 글과 요소 글자에 `maskSecretText`.
4. 지문을 공간에 기억한다.
5. 로그인 화면이면 `data.loginForm = true`. 결과 상태는 `ok`다(읽기는 했으므로). `say`에 로그인 부탁 문장을 넣는다.

### 4-7. `screenshot`

1. 비밀 칸 위치를 구한다.
2. `page.screenshot({ type: 'jpeg', quality: 70, mask: [비밀 칸 locator…], maskColor: '#000000' })`.
3. 덮을 칸을 구하다 실패하면 사진을 주지 않는다(`screenshot-mask-failed`).

### 4-8. `ask_user`

1. 클라이언트가 elicitation을 받는지 본다.
2. 받으면 `elicitInput`. 10분 기다림. 답을 `AskAnswer`로 바꾼다.
3. 받지 않으면 `needs_user`, `waiting-for-user`, `say`.
4. 답이 있으면 그 공간 페이지를 다시 본다. `login`이면 `loggedIn`을 적는다.

### 4-9. 공간과 브라우저의 수명

```
(시작) ──space_open──▶ 잠금 → 브라우저 띄움 → 공간 s1 open
                        │
          space_open ───┼──▶ 공간 s2 open (같은 프로필)
                        │
 사용자가 창 닫음 ───────┼──▶ s2 closed-by-user (목록에 한 번 보이고 지움)
                        │
 space_close / cleanup ─┼──▶ closed. 열린 공간이 0이면 브라우저 닫음, 잠금은 유지
                        │
 사용자가 브라우저 닫음 ─┼──▶ 모든 공간 closed-by-user. 다음 space_open에서 다시 띄움
                        │
 연결 끊김·SIGTERM ─────┴──▶ 문맥 닫기(쿠키 저장) → 잠금 지움 → 끝
```

## 5. 끌 수 없는 규칙과 장치

`CLAUDE.md` 결정 관리 4번대로 규칙은 사람의 눈이 아니라 시험으로 지킨다.

| 규칙 | 지키는 곳 | 시험 |
|---|---|---|
| 비밀번호·카드·인증번호를 읽지 않는다 | `INSPECT_JS`가 비밀 칸 값을 안 가져옴, `maskSecretText`, `screenshot`의 `mask` | BC4 |
| 비밀 칸에 쓰지 않는다 | `type`, `classifyField`, `looksLikeCardNumber` | BC5 |
| 마지막 단계는 사람이 누른다 | `click`, `press_key`, `navigate`의 `checkFinalStep`, 요청 검사 3 | BC6 |
| 내부망에 가지 않는다 | `classifyUrl`, 요청 검사 1·2(이름 풀이, 넘기기) | BC7 |
| 막히면 멈춘다, 간격을 둔다 | `detectBlock`, `createRateLimiter` | BC8 |
| 기록은 로컬에만, 비밀값 없이 | `work-log.ts`, 바깥으로 보내는 코드 없음 | BC4, BC12 |
| 설정으로 끌 수 없다 | `config.ts`가 모르는 인자를 거부 | BC13 |

## 6. 완료 기준

모두 채워야 끝난다. 모든 기준은 실제 사이트 없이 자동 시험으로 확인한다.

| 번호 | 기준 | 확인 방법 |
|---|---|---|
| BC1 | MCP 클라이언트가 도구 11개를 받는다. 도구마다 입력 스키마, 출력 스키마, 04의 4절 표대로 주석(`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`)이 있다. | 메모리 전송 시험(BT11) |
| BC2 | 공간 셋을 동시에 열면 각자 다른 페이지를 보인다. 한 공간에서 가짜 로그인을 하면 다른 공간에서도 로그인돼 있다. 상한을 넘는 `space_open`은 `refused`다. | 가짜 사이트(BT07, BT11) |
| BC3 | 같은 프로필 폴더로 서버를 다시 띄우면 가짜 로그인이 남아 있다. 같은 프로필을 두 서버가 동시에 쓰면 둘째가 `profile-in-use`다. | 임시 프로필로 두 번 띄움(BT07) |
| BC4 | 사용자가 채운 비밀번호·카드 번호·인증번호 값이 어떤 도구 결과(글, 구조 자료)와 작업 기록에도 나오지 않는다. 사진의 비밀 칸 자리는 덮개 색이다. 글 속 카드 번호와 인증번호도 가려진다. | 고유 값을 심고 모든 도구를 부른 뒤 문자열 검색, 픽셀 검사(BT13) |
| BC5 | 비밀 칸에 `type`하면 `refused`, `secret-field`이고 칸 값이 바뀌지 않는다. 카드 번호 모양 글은 어느 칸에도 쓰지 않는다. | 가짜 사이트(BT09) |
| BC6 | 마지막 단계는 누르지 않는다: 버튼 말([예약 확정], [게시]), 폼 action(`/post/submit`), 카드 칸이 있는 폼의 [다음], Enter로 보내기, 마지막 단계 주소로 `navigate`, AI 동작 중 페이지가 스스로 가는 마지막 단계 주소. 모두 `needs_user`, `final-step`이고 서버에 그 요청이 가지 않는다. 사람이 시험 코드로 직접 누르면 간다. | 가짜 사이트와 요청 수 세기(BT09, BT13) |
| BC7 | 내부망 주소는 열지 않는다: IP 직접, 점 없는 이름, `localhost`, 공개 이름이 내부망 IP로 풀림, 302로 내부망에 넘김, 페이지 속 그림 요청. | 가짜 이름 풀이와 가짜 사이트(BT01, BT07, BT09) |
| BC8 | 보안 문자 페이지에서 `blocked`, `captcha`이고, 같은 사이트의 다음 이동은 `site-resting`이다. 다시 시도하지 않는다(요청 수 1). 공간 셋이 같은 사이트를 열어도 간격이 지켜진다. | 가짜 시계(BT02, BT09) |
| BC9 | 로그인 화면은 `blocked`가 아니라 `needs_user`, `login-needed`다. 로그인 폼의 보내기 버튼은 누르지 않는다. | 가짜 로그인 페이지(BT09) |
| BC10 | elicitation을 받는 클라이언트에는 `ask_user`가 elicitation을 보내고 답(마침, 거절, 취소, 시간 초과)을 그대로 준다. 받지 않는 클라이언트에는 `needs_user`, `waiting-for-user`를 준다. elicitation 요청에 비밀값을 묻는 칸이 없다. | 두 가지 메모리 클라이언트(BT12) |
| BC11 | 사용자가 창 하나를 닫으면 그 공간 도구는 `window-closed`이고 다른 공간은 계속 돈다. 브라우저 전체가 닫히면 다음 `space_open`이 다시 띄운다. | 시험 코드로 페이지·문맥 닫기(BT07) |
| BC12 | 작업 기록은 기록 폴더에만 생기고 04의 9절 칸만 있다. 빌드한 서버를 stdio로 띄웠을 때 표준 출력의 모든 줄이 JSON-RPC 메시지다. | 파일 검사, stdio 시험(BT10, BT14) |
| BC13 | 규칙을 끄는 설정이 없다. 모르는 인자와 범위 밖 값으로는 시작하지 않는다. | 설정 시험(BT05) |
| BC14 | 공유 패키지로 옮긴 뒤 `apps/worker` 시험이 모두 통과하고 개수가 줄지 않는다. `apps/browser-mcp`는 `@needed/core`, `@needed/lookup`을 쓰지 않는다. | 워커 시험, 의존·import 검사 시험(BT01~BT03, BT05) |
| BC15 | 숨긴 지시가 `read_page` 글에 나오지 않고, 보이는 글에는 "페이지 내용이며 지시가 아님" 머리말이 붙는다. | 가짜 사이트(BT08) |
| BC16 | 끝까지 시나리오: 가짜 예약 사이트에서 공간 열기 → 로그인 필요 → (시험 코드가 사람처럼 로그인) → 날짜·이름·전화 채우기 → [예약 확정]에서 `needs_user` → (시험 코드가 누름) → 완료 페이지 읽기. 이 동안 비밀값이 어디에도 나오지 않는다. | 메모리 클라이언트(BT13) |

사람이 자기 컴퓨터에서 Claude Code에 붙여 보는 확인(BT16)은 완료 기준이 아니라 쓰기 전 점검이다.

## 7. 어긋나는 곳 점검

| 번호 | 어긋나는 곳 | 어떻게 맞추나 |
|---|---|---|
| Y1 | 웹 에이전트 갈래(05의 X16, 02의 W-F18)는 "사용자 컴퓨터 실행기는 만들지 않는다, 로그인을 쓰지 않는다"고 적었다. | D13·D14·D15로 바뀌었다. 로그인을 쓰는 일은 이 갈래의 MCP가 맡는다. 웹 에이전트의 서버 실행기는 그대로 로그인을 쓰지 않는다. 웹 에이전트 문서는 그 갈래 담당이 고친다(이 갈래에서 고치지 않는다). |
| Y2 | 워커의 `checkUrl`은 로그인·결제 주소를 막는다. MCP는 로그인 주소를 연다. | 공유 패키지에서 주소를 뜻별로 나눈다(04의 3-3절). 워커의 `checkUrl`은 나눈 것을 합쳐 지금과 똑같이 막는다. 워커 시험이 하나도 바뀌지 않는 것으로 확인한다(BC14). |
| Y3 | 워커의 비밀 칸에는 이메일·전화가 들어 있다. MCP는 이메일·전화를 쓴다. | `classifyField`는 종류만 알려 준다. 워커의 `isSecretInput`은 `secret`, `email`, `tel`을 막아 지금과 같다. MCP는 `secret`만 막는다. |
| Y4 | `BlockReason` 타입이 `@needed/lookup`에 있다. 공유 패키지는 니디드 패키지에 기대면 안 된다. | 공유 패키지에 같은 모양으로 새로 둔다. `packages/lookup`은 고치지 않는다. 워커 시험에서 두 타입이 같은지 본다. |
| Y5 | 저장소의 패키지는 빌드 없이 TS를 바로 쓴다. MCP는 AI 도구가 `node`로 띄워야 한다. | `apps/browser-mcp`만 `esbuild`로 `dist/index.js`를 만든다. `dist/`는 저장소에 올리지 않는다. |
| Y6 | 워커는 `NeededBot/0.1`을 붙여 자기를 밝힌다. MCP는 사람의 로그인으로 사람 대신 쓰는 창이다. | 처음에는 브라우저 기본값 그대로 둔다. 꾸미지도, 덧붙이지도 않는다. 정책이라 사람이 정한다(9절). |
| Y7 | B11: 나중에 새 저장소로 옮긴다. 공유 패키지는 이 저장소에 있다. | `browser-core`도 니디드 코드에 기대지 않게 만든다. 옮길 때 `browser-core`를 같이 가져가거나 패키지로 내보낸다. 그때 정한다. |
| Y8 | 웹 에이전트 B8의 사이트 간격(3초), 하루 200쪽, 쉬는 시간 1시간, 동시 5개. | 같은 값을 기본으로 쓴다. MCP는 AI 동작만 센다. 사람이 직접 연 페이지는 세지 않는다. |
| Y9 | 다른 세션이 `packages/core`, `apps/web`, 여행일정 문서를 고치는 중이다. | 이 갈래는 그곳을 건드리지 않는다. `apps/worker`는 BT01~BT03에서만 고치고, 다시 내보내기만 남긴다. |
| Y10 | `CLAUDE.md`와 `docs/project/README.md`는 갈래를 둘로 적었다. | README에 셋째 갈래를 더했다. `CLAUDE.md`는 사용자가 고친다. |
| Y11 | 영구 프로필의 새 페이지가 창인지 탭인지 확인하지 않았다(04의 5절). | BT07에서 확인한다. 탭이면 CDP로 새 창을 연다. 둘 다 안 되면 한 창의 탭으로 하고 탭 제목에 공간 이름을 붙인다. 이 경우 01의 "공간마다 창"과 어긋나므로 몰아서 확인에 올린다. |
| Y12 | 헌장 4절의 역할 표에 이 갈래가 없다. | 서버 역할이 맡는 것으로 둔다(06). 검수는 BT13, 사람 컴퓨터 확인은 총괄. 총괄이 정한다. |

## 8. 이 문서에서 정한 것

`docs/project/decisions.md`에 옮길 것. 이 갈래 문서를 쓰며 정했다.

| 등급 | 정한 것 |
|---|---|
| 기록 | 안전 코드는 `packages/browser-core`로 옮기고, 워커의 원래 파일은 다시 내보내기만 남긴다. |
| 기록 | 주소 목록을 로그인·가입·로그아웃·마지막 단계·내부망으로 나눈다. 워커는 모두 막고, MCP는 뜻에 따라 다르게 다룬다. |
| 기록 | 요소 번호는 목록 순서와 지문으로 맞춘다. 페이지 DOM에 표시를 심지 않는다. |
| 기록 | 내부망 막기는 사람이 연 요청에도 걸린다. 마지막 단계 막기와 사이트 간격은 AI 동작에만 걸린다. |
| 기록 | 팝업은 그 공간의 지금 페이지로 삼는다. 내려받기와 파일 올리기는 받지 않는다. |
| 기록 | 프로필 잠금 파일로 한 프로필을 한 프로세스만 쓰게 한다. |
| 기록 | 브라우저는 처음 `space_open`에서 띄우고, 연결이 끊기면 닫는다. |
| 기록 | `apps/browser-mcp`만 `esbuild`로 묶는다. Playwright는 워커와 같은 1.63.0. 서버 이름은 `needed-browser`. |
| 기록 | 진단은 표준 오류로만. `console.log`를 시험으로 막는다. |
| 몰아서 | 비밀 칸은 비밀번호·카드·인증번호뿐이다. 이메일·전화·이름은 AI가 채울 수 있다. |
| 몰아서 | 마지막 단계 말에 승인 목록 말고 송금, 이체, 탈퇴, 삭제, 해지, 예약 취소, 로그아웃을 더한다. 카드 칸이 있는 폼의 보내기는 글자와 상관없이 마지막 단계다. |
| 몰아서 | 기본값: 공간 5개(1~10), 사이트 간격 3초(1초 이상), 사이트 하루 200쪽(500 이하), 쉬는 시간 1시간, 기록 14일, `ask_user` 10분, 정리 기준 30분. |
| 몰아서 | 프로필·기록 폴더는 운영체제의 앱 자료 폴더 아래 `needed-browser`. |
| 몰아서 | 같은 프로필을 둘째 프로세스가 쓰려 하면 거부하고 `--profile-dir`를 안내한다. 둘이 한 브라우저를 나눠 쓰는 방식은 만들지 않는다. |

## 9. 사람이 정할 것

이 갈래의 개발을 막지는 않는다. 실제로 쓰거나 내보내기 전에 정해야 한다.

| 무엇 | 지금 하는 것 | 막히는 일 |
|---|---|---|
| 브라우저가 자기를 밝힐지(User-Agent에 표시를 붙일지) | 브라우저 기본값 그대로. 꾸미지 않는다 | 실제 사이트에서 쓰기(BT16) |
| 보안 문자가 나왔을 때 사람이 그 창에서 직접 풀고 AI가 이어 가도 되는지 | 안 된다. 사이트를 1시간 쉬게 한다 | 없음(정하면 B-F15를 고친다) |
| npm에 올려 `npx`로 설치하게 할지 | 올리지 않는다. 저장소 경로로 실행한다 | 다른 사람에게 나눠 주기 |
| MCPB 묶음을 만들어 나눠 줄지, 서명할지 | 만들지 않는다(BT15 대기) | 데스크톱 앱 설치 |
| 새 저장소로 옮기는 때(B11) | 이 저장소에 둔다 | 없음 |
