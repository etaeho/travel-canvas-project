# 웹 에이전트 기술 스펙

앞 문서: `01-planning.md`, `02-features.md`, `03-dialog.md`

읽는 사람: 서버와 화면을 만드는 개발 팀.

표시: **[정함]**은 이 문서에서 정한 것이다(`decisions.md`에 올린다). **[만드는 사람]**은 기본안을 두었지만 만드는 사람이 바꿀 수 있는 것이다. 바꾸면 이 문서와 05를 고친다. **[확인 필요]**는 아직 확인하지 않은 것이다.

## 1. 지금 있는 것

| 있는 것 | 내용 |
|---|---|
| `apps/web` | Vite + React + TypeScript 화면. 서버가 없다. 데이터는 `data/gyeongju/*.json`을 빌드에 넣는다. |
| `packages/core` | 일정 계산 핵심 로직. 타입은 `src/types.ts`. 테스트는 vitest. |
| 화면 끝까지 시험 | `apps/web/e2e/gyeongju.e2e.cjs`. `node --test`와 Playwright Chromium으로 돈다. |
| 길찾기 | `scripts/geocode.mjs`가 GitHub Actions에서 카카오모빌리티를 부른다. 결과는 `data/gyeongju/drive-matrix.json`. |
| Node | 개발 환경은 v22. |

[확인 필요] 저장소 루트에서 `playwright` 패키지가 잡히지 않는다(`node -e "require.resolve('playwright')"` 실패, 2026-12-14). e2e가 어디의 Playwright를 쓰는지 WT08에서 확인한다.

## 2. 언어와 구조

- **언어는 TypeScript.** 화면, 핵심 로직과 같다. [정함]
- **런타임은 Node 22.** [정함]
- **새로 만드는 곳**

| 곳 | 맡은 역할(헌장) | 하는 일 |
|---|---|---|
| `packages/lookup` | 서버 [확인 필요: 총괄이 역할을 정한다] | 화면과 서버가 같이 쓰는 타입. 순수 규칙(확인 상태 매기기, 광고 표시, 충돌 찾기). 브라우저·네트워크 없음. |
| `apps/worker` | 서버 | 브라우저 실행기, 안전 장치, Claude 호출, 탐색 루프, 여러 AI 동시 실행, 걸음 기록, 길찾기, 비용 기록. |
| `apps/api` | 서버 | 요청 받기, 접근 암호, 진행 알림 보내기, 여행 묶음 저장소와 짧은 보관, 정리하기. |
| `apps/web` 안의 새 파일 | 화면 개발 | 버튼, 진행 표시, 결과 카드, 충돌 고르기, 암호 입력. |

- **처음에는 한 프로세스로 돈다.** `apps/api`가 `apps/worker`의 `runLookup()`을 불러 쓴다. 코드는 나누고 실행은 합친다. 서버 장비가 정해지고(P1) 동시 요청이 늘면 나눈다. [정함]
- **HTTP 서버 라이브러리**: Hono를 권한다. 작고, 스트리밍 응답을 쓰기 쉽다. [만드는 사람]
- **테스트는 vitest.** 기존과 같다. 브라우저가 필요한 테스트는 저장해 둔 페이지로 돈다. [정함]

## 3. API

### 3-1. 알아보기 요청

```
POST /api/lookups
머리글: X-Needed-Invite: <초대 암호>
        Content-Type: application/json
        Accept: text/event-stream
본문: LookupBatchRequest (05의 2절). 장소 하나도, 일정 전체도 같은 요청이다.
응답: 200, Content-Type: text/event-stream
```

- 장소 하나를 알아볼 때는 `items`에 하나만 넣는다. 일정 전체는 여럿을 넣는다.
- 모든 요청에 여행 묶음 번호 `spaceId`가 붙는다. 화면이 여행마다 만들어 기억한다(무작위 UUID).

- **진행 상황은 SSE로 보낸다.** 요청 한 번에 같은 응답으로 진행 알림과 결과를 흘려보낸다. [만드는 사람]
- 화면은 `EventSource` 대신 `fetch`로 응답 본문을 읽는다. `EventSource`는 머리글을 붙일 수 없어서 암호를 못 보낸다.
- **전체 취소는 연결을 끊는 것이다.** 화면이 `AbortController`로 요청을 끊으면 서버는 연결 닫힘을 보고 모든 루프를 멈춘다. [만드는 사람]
- **AI 하나만 멈추기**: `POST /api/spaces/:spaceId/agents/:agentId/stop`. [만드는 사람]

### 3-2. 흘려보내는 이벤트

| 이벤트 | 데이터 | 언제 |
|---|---|---|
| `agent` | `{ agentId, placeName, state: 'queued' \| 'running' \| 'done' \| 'stopped' \| 'failed' }` | AI 하나의 상태가 바뀔 때 |
| `started` | `{ agentId, lookupId, deadlineAt }` | AI 하나가 시작 |
| `progress` | `{ agentId, kind: 'site' \| 'blocked' \| 'task-done', label, host? }` | 03의 8절 |
| `step` | `TrailStep` (사진은 주소로) | 걸음 하나(W-F15) |
| `result` | `{ agentId, result: LookupResult }` | AI 하나가 끝날 때 |
| `error` | `{ agentId?, code, message }` | 실패. `agentId`가 없으면 요청 전체 실패 |
| `batch-done` | `{ done, failed, stopped }` | 모든 AI가 끝날 때 |

- 15초마다 주석 줄(`: keep-alive`)을 보낸다. 중간 장치가 연결을 끊지 않게 한다. [만드는 사람]

### 3-3. 기타

| 요청 | 하는 일 |
|---|---|
| `GET /api/health` | 서버가 살아 있는지. 암호 없이. 키가 있는지 여부는 알리지 않는다. |
| `GET /api/spaces/:spaceId` | 그 여행 묶음의 장소별 최근 결과와 AI 목록. 암호 필요. |
| `GET /api/spaces/:spaceId/agents/:agentId/trail` | 걸음 목록. 암호 필요. |
| `GET /api/spaces/:spaceId/shots/:shotId` | 작은 화면 사진(JPEG). 암호 필요. 응답에 `Cache-Control: no-store`, `Content-Disposition: inline`. |
| `DELETE /api/spaces/:spaceId/trail` | 정리하기. 걸음과 사진을 지운다. 결과는 남긴다. 진행 중인 AI가 있으면 409. |

사진 주소에도 암호가 필요하다. 그래서 화면은 `<img src>` 대신 `fetch`로 받아 `blob:` 주소로 보여 준다. [만드는 사람]

### 3-4. 개발 중 연결

- `apps/web`의 Vite 개발 서버에서 `/api`를 `apps/api`로 넘긴다(`vite.config.ts`의 `server.proxy`). [만드는 사람]
- 서버 주소가 정해지기 전까지 배포된 화면에서는 버튼을 숨긴다. 서버 주소는 빌드 변수 `VITE_LOOKUP_API`로 받는다. 없으면 숨긴다. [정함]

## 4. 보관과 저장

- **여행 묶음 저장소(`SpaceStore`)는 프로세스 메모리에 둔다.** 묶음마다 장소별 최근 결과, AI 목록, 걸음 기록, 작은 사진을 둔다. 서버가 다시 켜지면 사라진다. DB는 4단계부터다. [만드는 사람: 방식]
- **짧은 보관**은 이 저장소에서 찾는다. 열쇠는 `spaceId|장소 번호 또는 이름|날짜|할 일 목록`. 다른 묶음의 결과는 쓰지 않는다.
- 보관 기간: 결과, 걸음, 사진 모두 24시간. 마지막으로 쓴 때부터 센다. [몰아서 확인: 24시간]
- 사진: JPEG, 폭 320픽셀, 품질 60 안팎. AI 하나에 최대 60장(동작 상한과 같다). 묶음 하나에 최대 50MB. 넘으면 오래된 사진부터 지우고 걸음에 "사진 지움"을 남긴다. [만드는 사람]
- 보관하지 않는 것: 페이지 원문, 원래 크기 화면 사진, 쿠키.
- 근거 검사를 위해 페이지 글은 한 번 알아보는 동안만 메모리에 둔다. 끝나면 버린다.
- **기록**: 한 번 알아볼 때마다 `RunLog` 한 줄을 JSON Lines 파일로 남긴다. 파일 위치는 환경 변수 `LOOKUP_LOG_DIR`. 기본값은 `apps/worker/.logs/`. [만드는 사람] 이 폴더는 저장소에 올리지 않는다. `.gitignore`에 넣는 일은 총괄에게 부탁한다.

## 5. Claude API

이 절의 값은 Anthropic 문서에서 확인했다(2026-12-14). 여기 없는 것은 문서로 확인하고 쓴다.

| 항목 | 값 |
|---|---|
| 모델 | `claude-opus-5-5` |
| 생각하기 | `thinking: { type: "adaptive" }` |
| 노력 수준 | `output_config.effort`. 이 모델의 기본은 `medium`. 우리는 `medium`을 명시한다. [만드는 사람: 실측 뒤 조정] |
| 스트리밍 | 요청이 길어질 수 있으니 스트리밍으로 부른다. TypeScript SDK의 정확한 함수 이름은 [확인 필요]. |
| 거절 처리 | 응답의 `stop_reason`이 `"refusal"`인지 본다. |
| 서버 쪽 대체 모델 | 베타 머리글 `server-side-fallback-2026-07-01`과 요청의 `fallbacks: "default"`. 대체 모델도 거절하면 실패로 끝낸다. |
| 브라우저 도구 | 도구 정의 `{"type": "browser_toolset_20260801"}`. 베타 머리글 필요 없음. |
| 실행 위치 | 클라이언트 쪽 도구다. 우리 서버가 브라우저를 띄우고 동작을 실행한다. 결과는 `tool_result`로 돌려주고 `"toolset_name": "browser"`를 함께 적는다. |
| 도구 구성원 | `navigate`, `read_page`, `left_click`, `type`, `screenshot` 등. 각 구성원의 입력 모양은 [확인 필요: 아래 문서]. |
| 꺼 두는 구성원 | `javascript_exec`, `file_upload`, `read_console`, `read_network`. 기본값이 꺼짐이다. 켜지 않는다. [정함] |
| 결과 보고 도구 | 우리 도구 `report_findings`를 함께 넘긴다. 입력 모양은 `AgentReport`(05의 2절). [정함] |
| 쓰지 않는 것 | Managed Agents. 브라우저 도구를 쓸 수 없다. |
| 보조 출처 | Anthropic이 돌리는 서버 도구 `web_search_20260318`, `web_fetch_20260318`이 있다. 주된 방법은 아니다. 공식 누리집 주소를 빨리 찾는 데 쓸지는 WT21 실측 뒤 정한다. [만드는 사람] |
| `max_tokens` | 16000. [만드는 사람] |

참고 문서:

- https://platform.claude.com/docs/en/agents-and-tools/tool-use/browser-use-tool.md
- https://platform.claude.com/docs/en/agents-and-tools/tool-use/browser-use-sdk.md

SDK에 브라우저 도구 도우미가 베타로 있다(Python, TypeScript). 정확한 클래스 이름과 쓰는 법은 [확인 필요]. 쓰더라도 6절의 검사는 우리 코드가 실행 전에 반드시 거친다. 도우미가 검사를 끼울 자리를 주지 않으면 쓰지 않는다.

### 5-1. Claude를 부르는 경계

- 탐색 루프는 Claude를 직접 부르지 않는다. `ClaudeClient` 경계를 거친다.

```ts
interface ClaudeClient {
  /** 대화 한 차례. 스트리밍으로 받아 다 모은 응답을 돌려준다. */
  turn(input: TurnInput, signal: AbortSignal): Promise<TurnOutput>;
}
```

- 진짜 구현: SDK를 쓴다. 키는 `ANTHROPIC_API_KEY`.
- 가짜 구현: 정해 둔 동작 목록을 차례로 내놓는다. 키 없이 루프 전체를 시험한다. [정함]
- `TurnOutput`에는 내용 블록, `stop_reason`, 토큰 수(`usage`), 실제 응답한 모델 이름을 담는다.

### 5-2. 단가

- 비용은 토큰 수 × 단가로 계산한다.
- `claude-opus-5-5`의 단가는 [확인 필요]. `apps/worker/src/log/prices.ts`에 출처 주소와 확인 날짜를 함께 적는다. 모르면 비용 칸을 `null`로 둔다.

## 6. 브라우저

| 항목 | 값 |
|---|---|
| 실행 | Playwright + Chromium, 화면 없이(headless). [정함] |
| CPU | 서버 장비가 정해지면(P1) 그 CPU(x86 또는 ARM)용 Chromium을 받는다. 개발 환경은 x86_64. ARM 리눅스에서 Playwright Chromium이 도는지 [확인 필요]. |
| 브라우저 정보 | 자기를 밝힌다. 기본 User-Agent 끝에 `NeededBot/0.1 (+안내 페이지 주소)`를 붙인다. 안내 페이지 주소는 [확인 필요: 사람이 정함]. 사람인 척하는 위장 도구를 쓰지 않는다. [정함] |
| 언어·시간대 | `ko-KR`, `Asia/Seoul`. |
| 창 크기 | 1280×800. [만드는 사람] |
| 상태 | 알아보기마다 새 브라우저 문맥. 쿠키·저장소를 남기지 않는다. 로그인 정보 없음. |
| 권한 | 위치, 알림, 카메라 등 모두 거절. 내려받기 막음. 팝업은 새 탭 대신 막음. |
| 동시 실행 | 동시에 도는 AI 수는 `LOOKUP_MAX_AGENTS`(기본 5). 서버 전체에서 센다. 넘으면 줄을 세운다. [만드는 사람] |
| 브라우저 문맥 | AI마다 새 문맥. 같은 Chromium 프로세스 하나를 같이 쓰되 쿠키·저장소는 문맥마다 따로다. |
| 공유하는 것 | 속도 제한기와 막힌 호스트 목록은 프로세스에 하나. 모든 AI가 같이 쓴다. |

### 6-1. 허용하는 동작

| 동작 | 허용 | 조건 |
|---|---|---|
| 주소 열기 | 함 | 주소 검사(6-2) 통과. 속도 제한(6-4) 통과. 막힌 사이트가 아님. |
| 페이지 읽기 | 함 | 읽은 글을 근거 검사용으로 메모리에 둔다. |
| 화면 찍기 | 함 | Claude가 요청한 화면 사진은 저장하지 않는다. 작업 화면용 작은 사진은 서버가 따로 찍는다(4절). |
| 누르기 | 조건부 | 대상의 글자·역할을 본다. 로그인·결제·예약하기·신청·구매·가입·글쓰기 계열이면 막는다. 누른 뒤 열리는 주소도 6-2로 검사한다. |
| 입력 | 조건부 | 검색창에만. 비밀번호·전화번호·이메일·카드 칸은 늘 막는다. 검색창 판단 기준은 05의 4-3절. |
| 폼 보내기 | 조건부 | 검색 폼만. |
| 자바스크립트 실행, 파일 올리기, 콘솔·네트워크 읽기 | 안 함 | 도구 정의에서 켜지 않는다. 혹시 요청이 오면 거부 결과를 돌려준다. |

브라우저 도구의 누르기가 대상을 어떤 모양(좌표, 요소 번호 등)으로 주는지 [확인 필요]. 좌표로 주면 서버가 그 좌표의 요소를 찾아 글자를 본다.

### 6-2. 주소 검사

- `http`, `https`만 허용한다. `file:`, `data:`, `javascript:`, `chrome:` 등은 막는다.
- 내부망으로 가는 주소를 막는다. `localhost`, 사설 IP 대역, 링크 로컬, 루프백. 이름을 IP로 바꾼 뒤에도 본다. 서버가 자기 내부를 들여다보는 데 쓰이지 않게 한다.
- 로그인·결제·예약 신청·가입 페이지 주소 규칙을 막는다. 규칙은 `apps/worker/src/guard/blocked-urls.ts` 한 곳에 둔다. 예: 경로에 `login`, `signin`, `signup`, `join`, `logout`, `payment`, `checkout`, `order`, `pay`, `booking/confirm`, `reserve/submit`가 들어간 주소. 알려진 로그인 호스트(예: `nid.naver.com`, `accounts.kakao.com`).
- 검사는 두 곳에서 한다. ① Claude의 동작을 실행하기 전. ② 브라우저 안의 모든 문서 요청(Playwright 요청 가로채기). 페이지가 스스로 넘기는 이동도 막기 위해서다.
- 검사에 걸린 문서 요청은 끊고, 다음 동작 결과에 "허용되지 않는 페이지로 가려다 막혔습니다"를 붙인다.

### 6-3. 차단 감지

- 아래 중 하나면 그 호스트를 막힌 것으로 본다.
  - 응답 코드 403, 429, 503(본문에 차단 안내가 있을 때).
  - 보안 문자: `captcha`, `recaptcha`, `hcaptcha` 요소나 글. "자동입력 방지", "보안문자", "로봇이 아닙니다", "비정상적인 접근", "접근이 제한".
  - 로그인 요구로 넘겨짐(6-2의 로그인 호스트·경로).
- 막히면: 그 알아보기 동안 그 호스트로 가는 요청을 모두 막는다. 서버 전체에서도 1시간 쉬게 한다. [몰아서 확인: 1시간]
- 다시 시도하지 않는다. 보안 문자 풀기, IP 바꾸기, 브라우저 정보 위장은 만들지 않는다. 이 줄은 바꾸지 않는다(D7).

### 6-4. 속도 제한

| 제한 | 기본값 |
|---|---|
| 같은 호스트 페이지 열기 간격 | 3초 이상 |
| 같은 호스트 하루 페이지 수 | 200 |
| 한 번 알아보기의 동작 수 | 60 |

[몰아서 확인: 세 값 모두] 한도를 넘으면 그 호스트는 그날 쓰지 않고 Claude에게 알린다. 기다려야 하면 기다린 뒤 연다(사용자 시간 상한 안에서).

### 6-5. 브라우저 실행기 경계

브라우저를 어디서 돌리든 탐색 루프가 바뀌지 않게 경계를 둔다.

```ts
interface BrowserRunner {
  /** AI 하나에 문맥 하나. 쿠키·저장소가 다른 문맥과 섞이지 않는다 */
  openContext(opts: { agentId: string; signal: AbortSignal }): Promise<BrowserContextHandle>;
  close(): Promise<void>;
}
interface BrowserContextHandle {
  /** 검사를 통과한 동작만 들어온다 */
  perform(action: BrowserAction): Promise<RawActionResult>;
  /** 서버가 근거 검사에 쓰는 보이는 글 */
  visibleText(): Promise<{ url: string; text: string; status: number | null }>;
  thumbnail(): Promise<Uint8Array>;
  /** 문서 요청마다 부른다. false면 끊는다 */
  setNavigationGuard(guard: (url: string) => boolean): void;
  close(): Promise<void>;
}
```

- 이번에 만드는 것: `PlaywrightRunner`(서버). [정함]
- 나중의 선택지: 사용자 컴퓨터에서 도는 실행기(데스크톱 동반 앱). 같은 경계로 붙인다. 이번에는 만들지 않는다. 붙이더라도 사용자의 로그인 상태는 쓰지 않는다. 쓰려면 사람이 정한다(05의 9절).
- 주소 검사, 차단 감지, 속도 제한, 근거 검사는 실행기 밖, 서버 코드에 둔다. 실행기가 바뀌어도 안전 장치는 그대로다. 다만 `setNavigationGuard`는 실행기가 지켜야 한다. 사용자 컴퓨터 실행기에서 이것을 어떻게 강제할지는 그때 다시 설계한다.

## 7. 시간

- 한 번 알아보기의 시간 상한 기본값 180초. AI마다 따로 센다. 줄 서서 기다린 시간은 넣지 않는다. [몰아서 확인] 화면 문구 "최대 3분"과 맞춘다.
- 일정 전체 알아보기에는 전체 상한을 따로 두지 않는다. 사용자가 "모두 멈추기"로 멈춘다.
- 상한에 이르면 Claude 호출을 끊고, 그때까지 받은 근거로 결과를 만든다.
- 페이지 하나 여는 시간 상한 20초. [만드는 사람]

## 8. 길찾기

- 차: 카카오모빌리티 길찾기를 서버에서 부른다. 키는 `KAKAO_REST_API_KEY`(서버 환경 변수). 키를 쓰는 법은 `scripts/geocode.mjs`를 참고한다. 엔드포인트와 응답 모양은 [확인 필요: 카카오모빌리티 문서].
- 카카오모빌리티가 답을 못 주면 그때만 Claude에게 길찾기 일을 맡긴다.
- 걷기: `packages/core`의 추정(`estimateTravel`)을 그대로 쓴다.
- [확인 필요] 카카오 키를 이 서버에도 둘지. 지금은 GitHub Actions 비밀값으로만 쓰는 것으로 보인다. P2와 함께 사람이 정한다.

## 9. 비밀값과 설정

모두 환경 변수로만 받는다. 저장소에 적지 않는다. 기록에 남기지 않는다.

| 이름 | 뜻 | 없으면 |
|---|---|---|
| `ANTHROPIC_API_KEY` | Claude API 키 (P2) | 진짜 Claude 호출을 하지 않는다. `LOOKUP_FAKE_CLAUDE=1`일 때만 가짜로 돈다. 아니면 `error: no_ai`. |
| `NEEDED_INVITE_CODE` | 초대 암호 | 모든 요청 거절 |
| `KAKAO_REST_API_KEY` | 카카오모빌리티 | 길찾기를 브라우저로만 |
| `LOOKUP_LOG_DIR` | 기록 폴더 | `apps/worker/.logs/` |
| `LOOKUP_FAKE_CLAUDE` | 가짜 Claude 쓰기(시험용) | 0 |
| `PORT` | API 포트 | 8787 [만드는 사람] |
| `LOOKUP_MAX_AGENTS` | 동시에 도는 AI 수 | 5 |

- 암호 비교는 길이와 상관없이 같은 시간이 걸리는 비교를 쓴다.
- 같은 곳에서 암호가 10번 틀리면 10분 막는다. [만드는 사람]
- 기록에 남기지 않는 것: 키, 암호, 쿠키, 요청 머리글 전체.

## 10. 기록(RunLog)

AI 하나마다 한 줄. 모양은 05의 2절 `RunLog`. 일정 전체 알아보기는 같은 `batchId`로 묶는다.

- 시작·끝 시각, 걸린 밀리초.
- 끝난 이유: 보고 완료, 시간 상한, 동작 상한, 취소, 모두 막힘, 거절, 오류.
- Claude 호출 수, 입력·출력 토큰 합계, 응답한 모델 이름(대체 모델로 넘어갔는지).
- 비용(원화 아님, 달러). 단가를 모르면 `null`.
- 브라우저 동작 수, 거부한 동작 목록(이유 포함), 호스트별 페이지 수, 막힌 호스트.
- 근거 검사에서 떨어진 값 수.

## 11. 제약

- 서버 장비가 정해지지 않았다(P1). 그때까지 개발 환경에서만 돈다. 업무용 장비는 쓰지 않는다.
- Claude API 키가 없다(P2). 키가 생기기 전까지 모든 자동 시험은 가짜 Claude와 저장해 둔 페이지로 돈다.
- 자동 시험은 실제 사이트에 가지 않는다(B4). 실제 사이트는 완료 확인 때 한 번만(WT21).
- 저장해 둔 페이지는 직접 만든 가짜 페이지다. 실제 사이트의 글과 사진을 저장소에 복사하지 않는다. [정함]
- 화면은 지금의 Vite 앱에 붙인다(B1). 결과 카드는 따로 떼어 옮기기 쉽게 만든다.
- `data/` 파일은 읽기만 한다(B3).
- 사용자의 로그인으로 하는 일(글쓰기, 예약, 결제)은 범위 밖이다. 개인 정보와 결제가 걸려 있다. 하려면 사람이 정한다(05의 9절).
- 공개 저장소다. 장비 이름, 내부 IP, 계정 이름, 키를 코드와 문서에 적지 않는다.
