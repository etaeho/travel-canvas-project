# needed-browser

AI 도구가 내 컴퓨터에 브라우저 창을 따로 띄워 웹 일을 하게 해 줍니다.
로그인과 마지막 버튼(예약 확정, 결제 같은 것)은 내가 그 창에서 직접 합니다.

Claude Code, Codex처럼 MCP를 쓰는 AI 도구에 붙여 씁니다.

## 준비

- Node.js 22 이상이 있어야 합니다. `node -v`로 확인합니다.
- 이 저장소를 내려받은 폴더에서 한 번만 실행합니다.

```bash
npm install
npx playwright install chromium
```

두 번째 줄은 AI가 쓸 브라우저(Chromium)를 받습니다. 평소 쓰는 브라우저와 따로 돕니다.

## 빌드

```bash
npm run build --workspace @needed/browser-mcp
```

`apps/browser-mcp/dist/index.js`가 생깁니다. AI 도구는 이 파일을 실행합니다.

아래 명령의 `<저장소>`는 이 저장소를 내려받은 폴더의 전체 경로로 바꿉니다. 예: `/Users/me/travel-canvas-project`.

## Claude Code에 붙이기

```bash
claude mcp add needed-browser -- node <저장소>/apps/browser-mcp/dist/index.js
```

모든 폴더에서 쓰려면 `--scope user`를 더합니다.

```bash
claude mcp add --scope user needed-browser -- node <저장소>/apps/browser-mcp/dist/index.js
```

붙었는지 보려면 Claude Code에서 "브라우저 도구 붙었어?"라고 물어봅니다.

## Codex에 붙이기

Codex의 설정 파일 `~/.codex/config.toml`에 아래를 더합니다.

```toml
[mcp_servers.needed-browser]
command = "node"
args = ["<저장소>/apps/browser-mcp/dist/index.js"]
```

이 설정 모양과 Codex의 등록 명령은 아직 확인하지 못했습니다. Codex 안내 문서와 맞춰 본 뒤 쓰세요.

## 그 밖의 AI 도구

MCP 서버 설정을 JSON으로 받는 도구에는 아래처럼 적습니다.

```json
{
  "mcpServers": {
    "needed-browser": {
      "command": "node",
      "args": ["<저장소>/apps/browser-mcp/dist/index.js"]
    }
  }
}
```

## 처음 로그인하기

1. AI에게 "로그인할 사이트 창 하나 열어 줘"라고 합니다.
2. 새 브라우저 창이 뜹니다. 창 제목 앞에 `[이름]`이 붙어 있습니다.
3. 그 창에서 직접 로그인합니다. AI는 비밀번호를 보지 못합니다.
4. AI 도구가 "창에서 마쳤나요"라고 물으면 마쳤다고 답합니다. 묻지 않으면 AI에게 "로그인했어"라고 말합니다.

로그인은 남습니다. AI 도구를 다시 켜도 다시 로그인하지 않아도 됩니다. 사이트가 로그인 유지를 허락할 때만 그렇습니다.

## 지키는 규칙

설정으로 끌 수 없습니다.

- 비밀번호, 카드 번호, 인증번호를 읽거나 쓰지 않습니다. 화면 사진에서도 그 칸은 검게 덮습니다.
- 예약 확정, 결제, 구매, 주문, 게시, 보내기 같은 마지막 버튼을 누르지 않습니다. 내가 창에서 누릅니다.
- 후기나 글을 대신 올리지 않습니다.
- 보안 문자를 풀지 않습니다. 사이트가 막으면 그 사이트를 한 시간 쉽니다.
- 막힘을 피하려고 브라우저 정보를 꾸미거나 접속 주소를 바꾸지 않습니다.
- 집이나 회사 안의 기기(공유기, 사내 서버 같은 내부망 주소)에 접속하지 않습니다.
- 내 평소 브라우저와 그 로그인을 쓰지 않습니다.
- 작업 기록을 밖으로 보내지 않습니다. 내 컴퓨터에만 남깁니다.
- 파일을 내려받거나 올리지 않습니다.

## 알아 둘 것

- 채팅처럼 실시간으로 주고받는 기능도 씁니다. 집이나 회사 안의 기기로는 이 연결도 잇지 않습니다.
- 한 사이트에서 읽은 번호나 이메일을 다른 사이트로 보내려 하면 멈추고 나에게 묻습니다. 실시간 기능으로 보내는 글도 같습니다.
- 값을 바꿔 적거나 잘게 나눠 보내면 알아채지 못할 수 있습니다. 이 규칙만 믿고 중요한 값을 맡기지 마세요.
- 페이지 안에 다른 사이트가 끼어 있으면, 실시간 기능에서 로그인이 이어지지 않을 수 있습니다.

## 폴더 위치와 지우는 법

로그인 정보와 작업 기록은 아래 폴더에 있습니다.

| 운영체제 | 폴더 |
|---|---|
| macOS | `~/Library/Application Support/needed-browser/` |
| Windows | `%LOCALAPPDATA%\needed-browser\` |
| Linux | `~/.local/share/needed-browser/` (`XDG_DATA_HOME`이 있으면 그 아래) |

- `profile/`: 브라우저 로그인 정보
- `logs/`: 작업 기록. 날짜별 파일이고 14일이 지나면 지웁니다. 어느 사이트의 어느 주소에서 무엇을 했는지만 남고, 쓴 글이나 페이지 내용은 남지 않습니다.

모든 로그인을 지우려면 AI 도구를 끈 뒤 이 폴더를 통째로 지웁니다.

## 설정

명령 뒤에 붙입니다. 예: `node <저장소>/apps/browser-mcp/dist/index.js --max-spaces 3`

| 인자 | 뜻 | 기본 |
|---|---|---|
| `--profile-dir <경로>` | 로그인 정보를 둘 폴더 | 위 표의 `profile/` |
| `--log-dir <경로>` | 작업 기록 폴더 | 위 표의 `logs/` |
| `--headless` | 창을 띄우지 않습니다. 이때는 내가 로그인할 수 없습니다 | 창을 띄움 |
| `--max-spaces <수>` | 한 번에 열 수 있는 창 수(1~10) | 5 |
| `--min-interval-ms <밀리초>` | 같은 사이트를 다시 열 때 기다리는 시간(1000 이상) | 3000 |
| `--daily-per-site <수>` | 한 사이트에서 하루에 여는 페이지 수(1~500) | 200 |
| `--log-days <일>` | 작업 기록을 두는 날 수(1~90) | 14 |

모르는 인자나 범위를 벗어난 값을 주면 시작하지 않습니다.

AI 도구 두 개가 같은 로그인 폴더를 함께 쓸 수는 없습니다. 둘째 도구에는 `--profile-dir`로 다른 폴더를 줍니다.
