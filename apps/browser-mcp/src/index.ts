// 실행 진입점. 설정을 읽고 표준 입출력에 MCP 서버를 잇는다.
// 표준 출력은 MCP 메시지 전용이다. 진단은 표준 오류로만 쓴다(04의 9절).
import { homedir } from 'node:os';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ConfigError, parseConfig, type Config } from './config';
import { createServer } from './server';

async function main(): Promise<void> {
  let config: Config;
  try {
    config = parseConfig(process.argv.slice(2), process.env, process.platform, homedir());
  } catch (error) {
    if (error instanceof ConfigError) {
      process.stderr.write(`needed-browser: 설정 오류. ${error.message}\n`);
      process.exit(2);
    }
    throw error;
  }
  const server = createServer(config);
  await server.connect(new StdioServerTransport());
}

main().catch((error: unknown) => {
  process.stderr.write(`needed-browser: 시작하지 못했습니다. ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
