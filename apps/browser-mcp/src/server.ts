// MCP 서버(05의 3절). 도구는 BT11에서 등록한다.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Config } from './config';
import type { TestDeps } from './deps';

export const SERVER_NAME = 'needed-browser';
export const SERVER_VERSION = '0.1.0';

export function createServer(config: Config, deps: TestDeps = {}): McpServer {
  void config;
  void deps;
  return new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });
}
