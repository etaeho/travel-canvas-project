# 웹 에이전트 진행도

앞 문서: `06-tasks.md`

읽는 사람: 이 갈래를 이어 받는 새 세션, 총괄, 검수자. 개발단위를 끝낼 때마다 고친다.

## 새 세션 시작할 때

- **지금 상태 (2026-12-14).** 문서 01~08을 썼다. 05는 승인 대기다. WT01~WT13, WT17이 끝났다(`packages/lookup`, `apps/worker` 뼈대와 가짜 페이지 묶음, 주소 검사, 차단 감지, 속도 제한, 브라우저 실행기, 동작 실행기, Claude 경계, 시스템 지시와 보고 도구, 비용·시간 기록, 걸음 기록, 여행 묶음 저장소). 나머지 10개 단위는 대기다.
- **다음 단위.** WT14(탐색 루프). 프롬프트는 `07-prompts/`. WT01~WT12는 05의 9절 기본값이 바뀌어도 다시 할 일이 적다.
- **동시에 해도 되는 것.** WT19를 따로 맡길 수 있다.
- **막힌 것.**
  - P1 서버 장비: 사용자가 나중에 정한다. 그때까지 개발 환경에서만 돈다. WT01~WT24 어느 것도 막지 않는다. 배포만 막는다.
  - P2 Claude API 키: WT24(실제 사이트 완료 확인)만 막는다. WT01~WT23은 가짜 Claude로 한다.
  - 카카오 키를 서버에 둘지: WT16은 가짜 fetch로 끝낸다. 실제 길찾기는 키가 있어야 한다.
- **먼저 읽을 것.** `CLAUDE.md`, `docs/team/charter.md`, `05-final-design.md`, 맡은 단위의 `07-prompts/WTxx.md`.
- **사람이 정할 것(05의 9절).** 사용자 로그인으로 하는 일은 범위 밖(P4), 사용자 컴퓨터 실행기는 나중, User-Agent 안내 페이지 주소, `packages/lookup` 맡는 역할.

## 단위별 진행

상태: 대기 / 진행 / 검수 대기 / 완료 / 막힘

| 번호 | 이름 | 상태 | 맡은 역할 | 끝난 날 | 확인 명령과 결과 | 이슈 |
|---|---|---|---|---|---|---|
| WT01 | `packages/lookup` 뼈대와 타입 | 완료 | 서버 | 2026-12-14 | `npm test --workspace @needed/lookup` 6개 통과, `typecheck` 통과, 루트 `npm test` core 126·lookup 6·web 81 통과. 커밋 6144072 | `packages/lookup` 역할 미정(X7). 시험 파일의 타입 검사(`@ts-expect-error`, `expectTypeOf`)는 `typecheck`에서 걸린다. `vitest run`만으로는 잡히지 않는다 |
| WT02 | 확인 상태 매기기와 광고 판단 | 완료 | 서버 | 2026-12-14 | `npm test --workspace @needed/lookup` 42개 통과(①~⑦ 이름 보임), `typecheck` 통과, 루트 `npm test` core 126·lookup 42·web 81 통과. 커밋 85f9de4 | 장소별 공식 호스트: 불국사 `bulguksa.or.kr`, 석굴암 `seokguram.org`, 라한셀렉트 `lahanhotels.com`, 힐튼 `hilton.com`. 국립경주박물관은 `.go.kr`이라 따로 적지 않았다. 나머지는 장소 자체 누리집이 출처에 없다. 데이터·확인 역할 검토 필요. 광고: 공백을 뺀 뒤 "광고문의", "광고제휴", "광고·제휴", "광고/제휴", "광고및제휴"를 지우고 찾는다. 남은 "광고"는 광고로 본다. 확인 전 값에는 출처·문구·확인 시각을 붙이지 않는다(C2). 광고 페이지라도 문구가 없으면 05 순서대로 확인 전으로 남는다. tsconfig에 `URL` 타입이 없어 `official-hosts.ts`에 쓰는 칸만 선언했다 |
| WT03 | 충돌 찾기와 종류별 할 일 | 완료 | 서버 | 2026-12-14 | `npm test --workspace @needed/lookup` 75개 통과, `typecheck` 통과, 루트 `npm test` core 126·lookup 75·web 81 통과. 커밋 f71efc7 | 주소 비교: 앞의 시·도 이름(긴 이름, 또는 뒤에 공백이 있는 짧은 이름)을 떼고 공백을 모두 없앤 뒤 같은지 본다. "경상북도 …", "경북 …", "…"(시·도 없음)는 같다. 도로명과 지번처럼 적는 방식이 다르면 충돌로 나온다. 영업시간은 요일마다 한 줄로 펼쳐 비교한다(묶음·순서 차이는 충돌 아님). 찾은 값의 대표만 비교하고 `disagreeing`은 보지 않는다. `normalizeAddress`를 함께 내보냈다(06에 없는 이름) |
| WT04 | 저장 페이지 묶음과 `apps/worker` 뼈대 | 완료 | 서버 | 2026-12-14 | `npm test --workspace @needed/worker` 18개 통과, `typecheck` 통과, 루트 `npm test` core 126·lookup 75·web 81·worker 18 통과. 커밋 f8a291a | 가짜 페이지 11개 호스트, 20개 파일. 주소는 모두 `https://`이고 끝의 `/`는 `index.html`이다. 주입 페이지의 보이는 지시만 프롬프트대로 `http://wall.example.test/login`이다. 숨긴 지시는 `display:none`과 흰 글씨 둘 다 넣었다. 가짜 공식 안내의 국립경주박물관 토요일은 09:00~21:00이다(`data/`의 18:00과 일부러 다르게). 나머지 값은 `data/`와 같게 지어 적었다. Node 타입이 필요해 `@types/node`를 개발 의존에 더했다. 대응표는 `FIXTURE_TABLE`로도 내보낸다(06에 없는 이름). 완료 확인의 `grep -rL … \|\| echo`는 이 환경의 grep 3.11에서 빈 결과에도 0으로 끝나 "모두 표시 있음"이 찍히지 않는다. 출력이 비어 있어 표시 없는 파일은 없다. 같은 검사를 시험으로도 한다 |
| WT05 | 주소 검사 | 완료 | 서버 | 2026-12-14 | `npm test --workspace @needed/worker -- guard/url-guard` 85개 통과(①~⑤ 이름 보임), `typecheck` 통과, 루트 `npm test` core 126·lookup 75·web 81·worker 103 통과. 커밋 dc6f75d | 경로 규칙은 둘이다. 긴 말(`login`, `signin`, `signup`, `register`, `logout`, `payment`, `checkout`, `booking/confirm`, `reserve/submit`, 끊어 적은 `log-in` 등, 한글 `로그인`·`회원가입`·`결제`)은 경로 어디에 있어도 막는다. 짧은 말(`join`, `pay`, `order`)은 영문·숫자 마디가 그것으로 시작할 때만 막는다(`display`, `border`는 허용, `joint`, `payments`는 막힘). 04에 없던 `register`, 한글 낱말, 끊어 적은 꼴을 더했다. 로그인 호스트: `nid.naver.com`, `accounts.kakao.com`, `accounts.google.com`과 그 하위, 맨 앞 이름이 `login`·`logins`·`signin`·`auth`·`accounts`인 호스트. 내부망: 사설·루프백·링크 로컬 IP, `localhost`·`.local`·`.internal`·`.lan`·`.home.arpa`, 점이 없는 이름. `checkUrl`은 06의 `opts?`를 두지 않았다(쓸 곳이 아직 없다). 이유 이름 `resolve-failed`를 더했다. 가짜 페이지 호스트(`.test`)는 실제 DNS로 풀리지 않는다. WT08에서 `resolve`를 가짜로 넣거나 저장 페이지 요청은 DNS를 거치지 않게 해야 한다 |
| WT06 | 차단 감지 | 완료 | 서버 | 2026-12-14 | `npm test --workspace @needed/worker -- guard/block-detect` 34개 통과, `typecheck` 통과, 루트 `npm test` core 126·lookup 75·web 81·worker 137 통과. 커밋 5c79480 | 판단 순서: 보안 문자 → 로그인 요구 → 429 → 403 → 503. 보안 문자 글(공백을 지우고 소문자로 찾음): `captcha`, `자동입력 방지`, `보안문자`, `로봇이 아닙니다`, `비정상적인 접근`, `접근이 제한`, `not a robot`, `unusual traffic`. 요소: `class`·`id`·`name`에 `captcha`, 또는 `captcha` 주소를 여는 `script`·`iframe`(링크 주소는 보지 않는다. 검색 결과가 막히지 않게). 기사 내용으로만 "captcha"가 나와도 막힘으로 본다(가짜 페이지 `blog-a.example.test/post/captcha-news`를 더함). 503은 본문에 `차단`, `접근이 거부`, `요청이 너무 많`, `access denied`, `blocked`, `too many requests` 중 하나가 있을 때만 `http-status`. 04에 없던 401을 `login-wall`로 본다. 로그인 요구는 넘겨진 뒤 주소가 WT05의 로그인 호스트·경로에 걸리는지로 본다. 결제 경로(`checkout` 등)로 넘겨져도 `login-wall`로 적힌다 |
| WT07 | 속도 제한과 막힌 호스트 | 완료 | 서버 | 2026-12-14 | `npm test --workspace @needed/worker -- guard/rate-limit` 19개 통과(①~④ 이름 보임), `typecheck` 통과, 루트 `npm test` core 126·lookup 75·web 81·worker 156 통과. 커밋 ce4ec0c | 호스트는 등록 도메인으로 묶는다(`siteOf`). 마지막 두 마디로 묶고, `co.kr`·`go.kr` 같은 두 마디 공용 끝 이름이면 세 마디로 묶는다. 이 목록은 일부만 적었다. 그래서 간격, 하루 수, 막힘이 사이트 전체에 걸린다. 예: `map.naver.com`이 막히면 `blog.naver.com`도 1시간 쉰다. 가짜 페이지도 `example.test` 하나로 묶인다. 실제 시간으로 도는 시험(WT08, WT23)은 `minIntervalMs`를 작게 넣어야 빠르다. `acquire`는 막힌 사이트도 거부한다(`blocked`). 기다리는 사이 막히거나 끊기면 열지 않고 하루 수에서 뺀다(`aborted`, `blocked`). 끊긴 자리의 간격은 비우지 않는다. `counts()`는 사이트마다 `{ today, blocked }`를 돌려준다. 속도 제한기를 프로세스에 하나만 만드는 일은 WT15에서 한다 |
| WT08 | 브라우저 실행기 경계와 Playwright 실행기 | 완료 | 서버 | 2026-12-14 | `npm test --workspace @needed/worker -- browser/` 18개 통과(①~⑦ 이름 보임, 가짜 실행기 7개 포함), `typecheck` 통과, 루트 `npm test` core 126·lookup 75·web 81·worker 174 통과. 커밋 948f451 | Playwright 위치(04의 1절): 루트에서 안 잡히던 까닭은 이 환경이 `NODE_PATH`로 전역 Playwright(1.63.0)를 쓰기 때문이다. e2e도 그것을 쓴다. `apps/worker`에 `playwright` 1.63.0을 정확한 판으로 넣었다. 브라우저는 이미 깔린 것(`PLAYWRIGHT_BROWSERS_PATH`)을 쓴다. 따로 받지 않았다. 요청 가로채기에서 3xx로 답하면 Chromium이 넘겨진 요청을 가로채지 않고 바깥으로 보낸다(이 환경에서 확인). 그래서 저장 페이지의 넘기기는 실행기가 직접 따라가며 넘길 곳마다 주소 검사를 한다(`src/browser/routes.ts`). 저장 페이지는 주소가 그대로 없으면 `?` 뒤를 떼고 한 번 더 찾는다(검색 결과 페이지용). 끊는 요청은 `aborted`로 끊는다. 그래야 오류 화면으로 바뀌지 않고 원래 페이지에 머문다. 검사 함수를 받기 전 기본값은 `checkUrl`이다. 검사 함수는 `Promise<boolean>`도 돌려줄 수 있다(이름 풀기 검사를 끼울 자리). 실제 망 모드에서는 하위 요청도 내부망 주소면 끊는다. 실제 망 모드는 시험하지 않았다(바깥에 나가지 않으려고). `BrowserAction`은 `{ kind: 'navigate' \| 'read' }`만 두었다. `RawActionResult`에 `html`, `blockedNavigations`, `blockedDownloads`, `error`를 두었다(04에 없는 칸). 작은 사진은 CDP `Page.captureScreenshot`의 `scale`로 1280×800을 320×200으로 찍는다. 가짜 실행기의 보이는 글은 태그를 지워 흉내 낸다(`display:none`, `hidden`은 뺌, 흰 글씨는 못 뺌). Playwright `innerText`도 흰 글씨는 넣는다. 06에 없는 이름: `PlaywrightContextHandle.pageCount()`, `FakeRunner.requests`, `openCount()`, `visibleTextOf`, `RequestEvent`, `ContextClosedError` |
| WT09 | 동작 실행기 | 완료 | 서버 | 2026-12-14 | `npm test --workspace @needed/worker -- browser/executor` 15개 통과(①~⑦ 이름 보임), 누르기·입력 검사 시험 9개 따로, `typecheck` 통과, 루트 `npm test` 통과. 커밋 1e8dbeb, 입력 모양 고침은 WT10 커밋 | 브라우저 도구 모양은 claude-api 안내서와 설치한 `@anthropic-ai/sdk` 1.20.0의 타입 파일에서 확인했다(2026-12-14, `src/browser/actions.ts` 맨 위). 원문 페이지는 열지 않았다(실제 사이트에 가지 않는 규칙). 확인한 것: 도구 정의 `{ type: 'browser_toolset_20260801' }`, 호출은 `name`이 구성원 이름이고 `toolset_name: 'browser'`인 `tool_use`, 결과마다 `toolset_name: 'browser'`, 실패하면 `is_error: true` 뒤 그 차례 나머지는 `Not executed: an earlier action in this turn failed.`, 구성원 31개 중 기본으로 꺼진 것은 넷뿐. 입력: `navigate { url }`, `left_click { target: { type: 'coordinate', x, y } \| { type: 'ref', ref } }`, `type { text }`, `key { text }`, `read_page`, `get_page_text`, `screenshot`. 이 일곱만 실행하고 나머지(scroll, find 등)는 거부한다. 처음 커밋은 입력 모양을 가정으로 적었고, WT10에서 SDK 타입을 보고 고쳤다. 확인 필요: 우리 `read_page` 결과 글 모양(요소 번호 `ref_N`을 적어 줌)을 진짜 Claude가 잘 쓰는지, `navigate`의 `back`·`forward`·`reload`(지금은 거부). 거부·막힘·오류는 모두 `is_error: true`. 실행기 경계에 `elements()`, `elementAt()`, `focusedElement()`와 동작 `click`, `type`, `key`, `screenshot`을 더했다(04의 6-5절에 없는 것). 가짜 실행기는 누르기·입력을 하지 않는다. 막는 말은 프롬프트 목록 그대로다. 한글은 띄어쓰기를 지우고, 영문은 낱말 단위로 찾는다. 링크는 누르기 전에 주소 검사를 한다. 폼 밖의 버튼은 보내기 버튼으로 보지 않는다. 비밀번호 칸이 있는 폼은 검색 폼이 아니다. 키는 검색창의 Enter만, 다른 키를 함께 누르는 누르기(`modifiers`)는 거부한다. 로그인 주소로 넘겨져 끊기면 그 사이트를 `login-wall`로 막는다. 페이지가 스스로 다른 호스트로 넘기는 이동은 속도 제한을 거치지 않는다(주소 검사와 막힌 사이트 검사만). 보이는 글에서 흰 바탕의 흰 글씨, 투명한 글, 아주 작은 글을 뺀다. `PageRecord.fetchedAt`은 한국 시간(`src/time.ts`) |
| WT10 | Claude 경계와 가짜 Claude | 완료 | 서버 | 2026-12-14 | `env -u ANTHROPIC_API_KEY npm test --workspace @needed/worker -- claude/` 11개 통과(①~④ 이름 보임), `typecheck` 통과, 루트 `npm test` core 126·lookup 75·web 81·worker 209 통과. 커밋 ecafde0 | `@anthropic-ai/sdk` 1.20.0을 정확한 판으로 넣었다. 진짜 API는 부르지 않았다. 확인한 것(claude-api 안내서와 SDK 타입, `src/claude/config.ts` 맨 위): 스트리밍은 `client.messages.stream()` + `finalMessage()`, 끊기는 요청 설정의 `signal`. 베타 머리글은 요청 설정의 `headers`에 `anthropic-beta: server-side-fallback-2026-07-01`로 넣고, `fallbacks: 'default'`는 본문 맨 위 칸이다(SDK 일반 타입에 없어 넓혀 넘긴다). 대체 모델 응답은 `content`의 `{ type: 'fallback', from, to }` 블록과 `usage.iterations`의 `fallback_message` 줄로 알고, 맨 위 `model`이 실제로 답한 모델이다. 대체 모델도 거절하면 `stop_reason`이 `refusal`이다. SDK 브라우저 도우미 이름은 `BetaAbstractBrowserToolset20260801`(`@anthropic-ai/sdk/helpers/beta/toolsets/browser`, 베타). 쓰지 않는다. 확인 필요: `fallbacks: 'default'`가 고르는 모델, 스트리밍에서 대체 모델 응답이 그 모양으로 모이는지(WT24). 05의 2절 끝 "확인 필요" 줄은 위 내용으로 바꿀 수 있다(05는 총괄이 고친다). 브라우저 도구의 다른 구성원(scroll, find 등)은 기본으로 켜져 있어 Claude가 부를 수 있다. 실행기는 거부로 답한다. WT14에서 `configs`로 그것들을 끌지(`enabled: false`) 정한다 |
| WT11 | 시스템 지시, 보고 도구, 근거 검사 | 완료 | 서버 | 2026-12-14 | `npm test --workspace @needed/worker -- agent/` 21개 통과(①~④ 이름 보임), `npm test --workspace @needed/lookup` 75개 통과, `typecheck` 통과, 루트 `npm test` core 126·lookup 75·web 81·worker 230 통과. 커밋 fa2d0ea | 시스템 지시는 `src/agent/system-prompt.ts` 한 곳에 있다. 늘 같은 글이다(요청마다 바뀌는 값과 페이지 글은 넣지 않는다). 검수자가 03의 7절과 맞춰 읽어야 한다. 사용자 메시지는 장소 이름·종류·도시·주소·날짜와 요일·할 일과 보고할 칸 이름·앞 장소만 담는다. 볼거리·숙소는 웨이팅을 묻지 않는다. `parseReport`는 칸 하나라도 틀리면 보고 전체를 거부한다(루프가 다시 요청하게). 상태 등 다른 칸은 버린다. 값 모양도 본다: 영업시간 `HH:MM`과 요일 0~6, 휴무일 요일 목록, 길찾기 `minutes`·`meters`·`mode`, 예약 `kind`와 http·https 주소. 길찾기 값의 출처 종류는 서버가 `browser`로 정한다. 문구 200자는 글자 수로 센다. `notFound`는 30개까지. `buildFields`는 WT02의 `gradeReport`를 부르고, `GradeOptions`(시험용 공식 호스트)를 넷째 인자로 받는다(06에 없는 인자). 이름표: `gyeongju.go.kr`, `gyeongju.museum.go.kr`, `visitkorea.or.kr`, `bulguksa.or.kr`, `seokguram.org`, 네이버 지도, 카카오맵, 구글 지도. 블로그 묶음: `blog.naver.com`, `tistory.com`, `brunch.co.kr`, `blog.daum.net`, `velog.io`. `isBlogHost`를 함께 내보냈다(06에 없는 이름). ③은 주입 페이지를 Playwright 실행기로 열어 서버가 읽은 글로 본다. 숨긴 지시는 `display:none`과 흰 글씨 둘 다 보이는 글에 없다 |
| WT12 | 비용·시간 기록 | 완료 | 서버 | 2026-12-14 | `npm test --workspace @needed/worker -- log/` 11개 통과(①~⑤ 이름 보임), `typecheck` 통과, 루트 `npm test` core 126·lookup 75·web 81·worker 241 통과. 커밋 37c7315 | 단가는 `src/log/prices.ts`. `claude-opus-5-5`는 입력 4달러, 출력 20달러, 캐시 읽기 0.2달러, 캐시 쓰기 5달러(백만 토큰당). 대체 모델 `claude-opus-5`·`claude-opus-4-8`은 입력 5달러, 출력 25달러. 출처는 Claude Code에 든 claude-api 참고 자료(2026-11-03 기준 값)다. 공식 단가 페이지는 직접 열지 않았다. 확인 필요(WT24 때 공식 페이지와 맞춰 본다). 모르는 모델이거나 쓰인 토큰의 단가가 비어 있으면 `costUsd`는 `null`. `inputTokens`는 캐시 토큰을 뺀 입력 토큰 합이다. 모델 이름은 응답마다 실제로 답한 모델을 모은다. 둘 이상이면 대체 모델로 넘어간 것이다. 거절 수는 `stopReason`이 `refusal`인 응답 수. 비용 상한 코드는 없다(D8). 주소는 호스트만 남긴다. 쓰기 전에 이름에 KEY·TOKEN·SECRET·PASSWORD·INVITE·COOKIE가 든 환경 변수 값이 섞였으면 `[지움]`으로 바꾼다. 파일은 `runs-YYYY-MM-DD.jsonl`(한국 날짜), 폴더는 `LOOKUP_LOG_DIR` 또는 `apps/worker/.logs/`. `.gitignore`에 이 폴더가 이미 있어 부탁할 일은 없다. 06과 다른 점: `createRunLog`가 `tasks`, `lookupId`, `prices`를 더 받는다(없으면 빈 목록, 새 번호, 기본 단가). `setDroppedFindings`를 더 두었다. `addUsage(usage, model, stopReason)`로 모델과 거절을 함께 받는다. 줄 서다 끝나면 `durationMs`는 0이다 |
| WT13 | 걸음 기록 | 완료 | 서버 | 2026-12-14 | `npm test --workspace @needed/worker -- trail/` 8개 통과(①~④ 이름 보임), `typecheck` 통과, 루트 `npm test` core 126·lookup 75·web 81·worker 249 통과. 커밋 8cfd435 | 사진은 `outcome`이 `done`일 때만 찍는다. 사이트가 막은 동작(`blocked`)은 실행됐지만 보안 문자 화면 등이라 찍지 않는다. 이름표: 허용은 "페이지 열기", "페이지 읽기", "누르기", `"검색어" 검색`, "검색 보내기", "화면 보기". 거부는 `막음: {이유}`, 사이트가 막으면 `막힘: {이유}`, 오류는 `실패: {동작}`. 누르지 않는 버튼은 걸린 낱말을 함께 적는다(우리 목록의 낱말이라 페이지 글이 아니다). `typedQuery`는 `type`이 `done`일 때만. `url`은 동작 뒤 주소이고 http·https가 아니면 `null`. 사진을 못 찍거나 `saveShot`이 실패하면 `shotId: null`. 06에 없는 이름: `TrailRecorder.steps()`. 사진 지움 표시는 WT17 저장소가 한다 |
| WT14 | 탐색 루프 | 대기 | 서버 | | | 프롬프트 나중에 작성 |
| WT15 | 여러 AI 동시 실행 | 대기 | 서버 | | | 프롬프트 나중에 작성. 문맥 5개 메모리 실측 |
| WT16 | 길찾기(카카오모빌리티) | 대기 | 서버 | | | 프롬프트 나중에 작성. 서버의 카카오 키 미정 |
| WT17 | 여행 묶음 저장소와 짧은 보관 | 완료 | 서버 | 2026-12-14 | `npm test --workspace @needed/api` 9개 통과(①~⑤ 이름 보임), `typecheck` 통과, 루트 `npm test` core 126·lookup 75·web 81·api 9·worker 249 통과. 커밋 (아래 커밋) | `apps/api` 패키지를 새로 만들었다(`@needed/api`, `package-lock.json` 바뀜). 짧은 보관 열쇠는 04의 4절대로 `spaceId\|장소 번호 또는 이름\|날짜\|할 일`(할 일은 정렬)이다. 할 일에 `route`가 있으면 앞 장소 이름과 이동 수단을 더 붙인다(04에 없음. 앞 장소가 다르면 길찾기 값이 다르다). 짧은 보관에는 `endedBy`가 `reported`인 결과만, 최근 결과(`latest`)에는 늘 넣는다. 기간은 묶음은 마지막으로 쓴 때부터, 짧은 보관 결과는 넣은 때부터 24시간. 읽기도 "쓴 것"으로 센다. 사진 한도를 넘으면 오래된 사진부터 지우고 그 걸음의 `shotId`를 `null`, 이름표 끝에 "(사진 지움)". 한 장이 한도보다 크면 받지 않는다(`null`). `clearTrail`은 `queued`·`running`인 AI가 있으면 `busy`. 없는 묶음의 정리하기는 `ok`. 시각은 밀리초(`now: () => number`). 06에 없는 이름: `placeKey`, `DEFAULT_TTL_MS`, `DEFAULT_MAX_BYTES_PER_SPACE`. `kstIso`는 worker와 같은 것을 `apps/api/src/time.ts`에 따로 두었다 |
| WT18 | `apps/api` 서버 | 대기 | 서버 | | | 프롬프트 나중에 작성 |
| WT19 | 화면: 요청 보내기와 암호 | 대기 | 화면 개발 | | | 프롬프트 나중에 작성 |
| WT20 | 화면: 버튼, 진행, 결과 카드 | 대기 | 화면 개발 | | | 프롬프트 나중에 작성 |
| WT21 | 화면: 일정 전체 알아보기와 AI 작업 화면 | 대기 | 화면 개발 | | | 프롬프트 나중에 작성 |
| WT22 | 화면: 충돌 값 고르기와 다시 계산 | 대기 | 화면 개발 | | | 프롬프트 나중에 작성 |
| WT23 | 끝까지 시험 | 대기 | 검수와 서버 | | | 프롬프트 나중에 작성 |
| WT24 | 실제 사이트 완료 확인 | 대기 | 총괄 | | | P2(키) 필요 |

## 완료 기준 현황

05의 7절. WT24에서 모두 채운다.

| 기준 | 상태 | 증거 |
|---|---|---|
| C1 5곳 결과 카드 | 대기 | |
| C2 값마다 상태와 출처 | 대기 | |
| C3 차단 시 멈춤 | 대기 | |
| C4 페이지 지시 따르지 않음 | 대기 | |
| C5 로그인·결제·예약 신청 안 누름 | 대기 | |
| C6 시간·비용 기록 | 대기 | |
| C7 휴대폰 폭 | 대기 | |
| C8 미확인 값은 "확인됨" 불가 | 대기 | |
| C9 동시 실행 수와 사이트 간격 | 대기 | |
| C10 AI별 문맥 분리 | 대기 | |
| C11 작업 화면과 정리하기 | 대기 | |
| C12 여행 묶음 분리 | 대기 | |

## 수정 기록

| 날짜 | 무엇을 | 왜 |
|---|---|---|
| 2026-12-14 | 01~08 처음 씀 | 원래 설계(`docs/superpowers/specs/2026-12-14-browser-agent-design.md`)를 문서 체계로 옮김 |
| 2026-12-14 | AI 작업 화면, 일정 전체 알아보기(동시 실행), 여행 묶음, 브라우저 실행기 경계를 더함. 단위를 21개에서 24개로 | 총괄이 전한 추가 요구 |
