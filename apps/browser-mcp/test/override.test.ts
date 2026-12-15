// 시험 전용 바꿔치기(TestDeps)가 실제 실행에서 닿지 않는지 본다(D16).
// 내부망 판단 바꾸기(isPrivateAddress)는 127.0.0.1 시험 서버를 쓰려고 넣은 것이다.
// 실행 진입점(src/index.ts)과 인자·환경 변수로는 넣을 수 없어야 한다.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ConfigError, parseConfig } from '../src/config';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));

/** TestDeps의 칸 이름 */
const TEST_ONLY = ['isPrivateAddress', 'resolve', 'upstream', 'siteHandler', 'socketHandler', 'routes', 'executablePath'];

describe('시험 전용 바꿔치기는 실제 실행에서 닿지 않는다', () => {
  const index = readFileSync(join(SRC, 'index.ts'), 'utf8');

  it('실행 진입점은 설정만 넘기고 TestDeps를 넘기지 않는다', () => {
    const calls = [...index.matchAll(/createNeededServer\(([^)]*)\)/g)].map((m) => m[1]?.trim());
    expect(calls).toEqual(['config']);
    expect(index).not.toMatch(/deps/i);
    for (const name of TEST_ONLY) expect(index, name).not.toContain(name);
  });

  it('설정 읽기는 TestDeps 칸을 모른다', () => {
    const config = readFileSync(join(SRC, 'config.ts'), 'utf8');
    expect(config).not.toMatch(/from '\.\/deps'/);
    expect(config).not.toMatch(/TestDeps|isPrivate|siteHandler|socketHandler|upstream/);
  });

  it('인자와 환경 변수로 내부망 판단을 바꿀 수 없다', () => {
    for (const arg of ['--is-private-address', '--allow-private', '--private-ok', '--resolve', '--upstream']) {
      expect(() => parseConfig([arg, '1'], {}, 'linux', '/home/u'), arg).toThrow(ConfigError);
    }
    for (const env of ['NEEDED_BROWSER_IS_PRIVATE_ADDRESS', 'NEEDED_BROWSER_ALLOW_PRIVATE', 'NEEDED_BROWSER_RESOLVE']) {
      expect(() => parseConfig([], { [env]: '1' }, 'linux', '/home/u'), env).toThrow(ConfigError);
    }
  });

  it('설정 결과에 바꿔치기 칸이 없다', () => {
    const config = parseConfig([], {}, 'linux', '/home/u');
    expect(Object.keys(config).sort()).toEqual(
      ['dailyPerSite', 'headless', 'lockFile', 'logDays', 'logDir', 'maxSpaces', 'minIntervalMs', 'profileDir'].sort(),
    );
  });

  it('빌드에 넣는 파일 가운데 deps.ts를 값으로 쓰는 곳은 없다(타입만 쓴다)', () => {
    for (const file of ['server.ts', 'browser/manager.ts', 'browser/network.ts', 'browser/websocket.ts', 'browser/blocking-proxy.ts']) {
      const text = readFileSync(join(SRC, file), 'utf8');
      for (const line of text.split('\n').filter((l) => /from '(\.\.?\/)+deps'/.test(l))) {
        expect(line, file).toMatch(/^(import|export) type /);
      }
    }
  });

  // 막는 프록시(D17, G15). 시험 전용 바꿔치기로도 끌 수 없어야 한다
  it('막는 프록시는 TestDeps를 받지 않는다. 내부망 판단 바꿔치기도 닿지 않는다', () => {
    const proxy = readFileSync(join(SRC, 'browser/blocking-proxy.ts'), 'utf8');
    expect(proxy).not.toMatch(/TestDeps|isPrivate|upstream|allow/i);
  });

  it('브라우저는 늘 막는 프록시 인자로 띄운다. 끄는 칸이 없다', () => {
    const manager = readFileSync(join(SRC, 'browser/manager.ts'), 'utf8');
    // 인자는 조건 없이 한 곳에서 넣는다
    expect(manager).toMatch(/\n\s+args: lockdownArgs\(\w+\.server\),\n/);
    // Playwright의 proxy 칸(환경 변수로 루프백 거치기를 끌 수 있다)과 기본 인자 빼기는 쓰지 않는다
    expect(manager).not.toMatch(/\bproxy:\s*\{|ignoreDefaultArgs|ignoreAllDefaultArgs/);
    const deps = readFileSync(join(SRC, 'deps.ts'), 'utf8');
    expect(deps).not.toMatch(/proxy|args\??:|lockdown/i);
  });

  it('인자와 환경 변수로 프록시를 바꾸거나 끌 수 없다', () => {
    for (const arg of ['--proxy-server', '--proxy', '--no-proxy', '--browser-arg', '--chromium-arg']) {
      expect(() => parseConfig([arg, 'x'], {}, 'linux', '/home/u'), arg).toThrow(ConfigError);
    }
    for (const env of ['NEEDED_BROWSER_PROXY', 'NEEDED_BROWSER_NO_PROXY', 'NEEDED_BROWSER_ARGS']) {
      expect(() => parseConfig([], { [env]: 'x' }, 'linux', '/home/u'), env).toThrow(ConfigError);
    }
  });
});
