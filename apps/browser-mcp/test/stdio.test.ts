// stdio 시험(06의 BT14 완료 확인 ①~④, 05의 BC12).
// 빌드한 dist/index.js를 띄워 표준 입출력으로 MCP를 주고받는다. 바깥 사이트에는 가지 않는다(빈 페이지만 연다).
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sc, startMcp, textOf } from './server/helpers';

const APP = fileURLToPath(new URL('..', import.meta.url));
const DIST = join(APP, 'dist', 'index.js');

let dir: string;
beforeAll(() => {
  // 시험할 때마다 새로 빌드한다
  execFileSync('npm', ['run', 'build'], { cwd: APP, stdio: 'ignore' });
  dir = mkdtempSync(join(tmpdir(), 'needed-stdio-'));
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('빌드한 서버를 stdio로', () => {
  it('① 도구 11개를 받는다', async () => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [DIST, '--headless', '--profile-dir', join(dir, 'p1', 'profile'), '--log-dir', join(dir, 'p1', 'logs')],
      stderr: 'pipe',
    });
    const client = new Client({ name: 'stdio-test', version: '0.0.0' });
    await client.connect(transport);
    expect(client.getServerVersion()).toMatchObject({ name: 'needed-browser' });
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(11);
    await client.close();
  });

  it('②③ 표준 출력의 모든 줄이 JSON-RPC다. 표준 입력이 닫히면 끝나고 잠금 파일이 지워진다', async () => {
    const profile = join(dir, 'p2', 'profile');
    const lockFile = `${profile}.lock`;
    const child = spawn(process.execPath, [DIST, '--headless', '--profile-dir', profile, '--log-dir', join(dir, 'p2', 'logs')], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => (stdout += chunk));
    child.stderr.resume();
    const exited = new Promise<number | null>((resolve) => child.on('exit', (code) => resolve(code)));

    const send = (message: unknown) => child.stdin.write(`${JSON.stringify(message)}\n`);
    const waitFor = async (id: number) => {
      const until = Date.now() + 60_000;
      while (Date.now() < until) {
        const line = stdout.split('\n').find((l) => l.includes(`"id":${id}`));
        if (line) return JSON.parse(line) as { result?: Record<string, unknown> };
        await new Promise((r) => setTimeout(r, 50));
      }
      throw new Error(`답 ${id}이 오지 않음`);
    };

    send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'raw', version: '0' } } });
    await waitFor(1);
    send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    expect(((await waitFor(2)).result?.tools as unknown[]).length).toBe(11);
    // 브라우저를 띄운다(빈 페이지만). 브라우저가 표준 출력에 쓰지 않는지도 본다
    send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'space_open', arguments: { name: '시험' } } });
    const opened = await waitFor(3);
    expect((opened.result?.structuredContent as { status: string }).status).toBe('ok');
    expect(existsSync(lockFile)).toBe(true);
    send({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'space_list', arguments: {} } });
    await waitFor(4);

    // ③ 표준 입력을 닫으면 브라우저를 닫고 끝난다
    child.stdin.end();
    expect(await exited).toBe(0);
    expect(existsSync(lockFile)).toBe(false);

    // ② 모든 줄이 JSON-RPC 메시지
    const lines = stdout.split('\n').filter((l) => l.length > 0);
    expect(lines.length).toBeGreaterThanOrEqual(4);
    for (const line of lines) expect(JSON.parse(line)).toMatchObject({ jsonrpc: '2.0' });
  });

  it('SIGTERM을 받으면 브라우저를 닫고 잠금을 지운 뒤 끝난다', async () => {
    const profile = join(dir, 'p3', 'profile');
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [DIST, '--headless', '--profile-dir', profile, '--log-dir', join(dir, 'p3', 'logs')],
      stderr: 'pipe',
    });
    const client = new Client({ name: 'stdio-test', version: '0.0.0' });
    await client.connect(transport);
    await client.callTool({ name: 'space_open', arguments: {} });
    expect(existsSync(`${profile}.lock`)).toBe(true);
    const pid = transport.pid!;
    const gone = new Promise<void>((resolve) => (transport.onclose = () => resolve()));
    process.kill(pid, 'SIGTERM');
    await gone;
    const until = Date.now() + 10_000;
    while (existsSync(`${profile}.lock`) && Date.now() < until) await new Promise((r) => setTimeout(r, 50));
    expect(existsSync(`${profile}.lock`)).toBe(false);
  });

  it('모르는 인자로는 시작하지 않는다(종료 코드 2, 표준 출력은 비어 있다)', async () => {
    const child = spawn(process.execPath, [DIST, '--allow-secrets'], { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c: Buffer) => (stdout += c.toString()));
    child.stderr.on('data', (c: Buffer) => (stderr += c.toString()));
    const code = await new Promise<number | null>((resolve) => child.on('exit', resolve));
    expect(code).toBe(2);
    expect(stdout).toBe('');
    expect(stderr).toContain('--allow-secrets');
  });
});

describe('브라우저가 없을 때', () => {
  it('④ space_open이 browser-not-installed와 설치 명령을 준다', async () => {
    const h = await startMcp({ deps: { executablePath: join(tmpdir(), 'no-such-dir', 'chrome') } });
    try {
      const result = await h.call('space_open', { name: '없음' });
      expect(sc(result)).toMatchObject({
        status: 'error',
        reason: 'browser-not-installed',
        say: '브라우저가 설치되지 않았습니다. `npx playwright install chromium`을 실행해 주세요.',
      });
      expect(textOf(result)).toContain('npx playwright install chromium');
    } finally {
      await h.dispose();
    }
  });
});
