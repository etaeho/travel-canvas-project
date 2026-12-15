// 브라우저 시험 도우미. 창 숨김, 임시 프로필, 가짜 사이트, 가짜 이름 풀이.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Resolve } from '@needed/browser-core';
import { createBrowserManager, type BrowserManager } from '../../src/browser/manager';
import type { RequestEvent } from '../../src/browser/network';
import { parseConfig, type Config } from '../../src/config';
import type { TestDeps } from '../../src/deps';
import { buildSiteHandler, buildSocketHandler, type SocketReceived } from '../sites/index';

/** 가짜 이름 풀이. internal.example.test만 내부망으로 풀린다 */
export const fakeResolve: Resolve = async (host) => {
  if (host === 'internal.example.test') return ['10.0.0.5'];
  if (host.endsWith('.test')) return ['100.1.2.3'];
  throw new Error(`이름을 모름: ${host}`);
};

export interface Harness {
  manager: BrowserManager;
  config: Config;
  dir: string;
  requests: RequestEvent[];
  /** 가짜 웹소켓 서버가 받은 글 */
  socketReceived: SocketReceived[];
  /** 대응표에 답한 요청 수 */
  fulfilled(url: string): number;
  dispose(): Promise<void>;
}

export function tempDir(prefix = 'needed-browser-'): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

/** 시험용 관리자. 같은 dir을 주면 같은 프로필을 쓴다 */
export function makeHarness(options: { dir?: string; maxSpaces?: number; deps?: TestDeps } = {}): Harness {
  const dir = options.dir ?? tempDir();
  const config = parseConfig(
    ['--headless', '--profile-dir', join(dir, 'profile'), '--log-dir', join(dir, 'logs'), '--max-spaces', String(options.maxSpaces ?? 5)],
    {},
    'linux',
    dir,
  );
  const requests: RequestEvent[] = [];
  const socketReceived: SocketReceived[] = [];
  const manager = createBrowserManager(config, {
    siteHandler: buildSiteHandler(),
    socketHandler: buildSocketHandler(socketReceived),
    resolve: fakeResolve,
    // 사이트 간격은 가짜 시계로. 기다리지 않는다
    sleep: async () => {},
    onRequest: (event) => requests.push(event),
    ...options.deps,
  });
  return {
    manager,
    config,
    dir,
    requests,
    socketReceived,
    fulfilled: (url) => requests.filter((r) => r.url === url && r.outcome === 'fulfilled').length,
    async dispose() {
      await manager.shutdown();
      if (!options.dir) rmSync(dir, { recursive: true, force: true });
    },
  };
}
