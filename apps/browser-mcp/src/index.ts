// 실행 진입점. 설정을 읽고 표준 입출력에 MCP 서버를 잇는다.
// 표준 출력은 MCP 메시지 전용이다. 진단은 표준 오류로만 쓴다(04의 9절).
// 표준 입력이 닫히거나 SIGINT·SIGTERM을 받으면 브라우저를 닫고(쿠키 저장) 잠금을 푼 뒤 끝낸다(05의 4-9절).
import { homedir } from 'node:os';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ConfigError, parseConfig, type Config } from './config';
import { createNeededServer } from './server';

type Env = Readonly<Record<string, string | undefined>>;

/** 끝낼 때 브라우저 닫기를 기다리는 시간 */
const SHUTDOWN_TIMEOUT_MS = 15_000;

export async function main(argv: readonly string[], env: Env): Promise<void> {
  let config: Config;
  try {
    config = parseConfig([...argv], env, process.platform, homedir());
  } catch (error) {
    if (error instanceof ConfigError) {
      process.stderr.write(`needed-browser: 설정 오류. ${error.message}\n`);
      process.exit(2);
    }
    throw error;
  }

  const needed = createNeededServer(config);
  let exiting = false;
  const exit = (code: number) => {
    if (exiting) return;
    exiting = true;
    // 브라우저가 멈춰 있어도 끝낸다
    const timer = setTimeout(() => process.exit(code), SHUTDOWN_TIMEOUT_MS);
    timer.unref();
    void needed.server
      .close()
      .catch(() => {})
      .then(() => needed.closed)
      .then(() => process.exit(code));
  };

  process.stdin.on('end', () => exit(0));
  process.stdin.on('close', () => exit(0));
  process.on('SIGINT', () => exit(0));
  process.on('SIGTERM', () => exit(0));
  // 연결이 끊기면(전송이 닫히면) 끝낸다
  needed.closed.then(() => exit(0)).catch(() => {});

  await needed.server.connect(new StdioServerTransport());
}

main(process.argv.slice(2), process.env).catch((error: unknown) => {
  process.stderr.write(`needed-browser: 시작하지 못했습니다. ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
