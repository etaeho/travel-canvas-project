// ⑦ LOOKUP_FAKE_CLAUDE=1로 서버를 띄우면 키 없이 저장 페이지로 끝까지 돈다.
// 진짜 서버 프로세스(main.ts)를 띄운다. 브라우저는 진짜 Chromium이고, 페이지는 저장 페이지뿐이다.
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import type { StreamEvent, TrailStep } from '@needed/lookup';

const API_DIR = fileURLToPath(new URL('..', import.meta.url));
const VITE_NODE = fileURLToPath(new URL('../../../node_modules/.bin/vite-node', import.meta.url));
const CODE = 'fake-mode-invite-7';
const SPACE = '33333333-3333-4333-8333-333333333333';

const children: ChildProcess[] = [];
const logDir = mkdtempSync(join(tmpdir(), 'api-main-log-'));

afterAll(() => {
  for (const c of children) c.kill('SIGTERM');
  rmSync(logDir, { recursive: true, force: true });
});

/** 서버를 띄우고 출력에서 포트를 읽는다 */
function startServer(extraEnv: Record<string, string>): Promise<{ base: string; output: () => string }> {
  const env: Record<string, string | undefined> = { ...process.env, PORT: '0', LOOKUP_LOG_DIR: logDir, ...extraEnv };
  delete env.ANTHROPIC_API_KEY;
  delete env.KAKAO_REST_API_KEY;
  if (!('NEEDED_INVITE_CODE' in extraEnv)) delete env.NEEDED_INVITE_CODE;
  const proc = spawn(VITE_NODE, ['src/main.ts'], { cwd: API_DIR, env, stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(proc);
  let out = '';
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`서버가 뜨지 않음: ${out}`)), 30_000);
    const onData = (chunk: Buffer) => {
      out += chunk.toString('utf8');
      const m = /포트 (\d+)/.exec(out);
      if (m) {
        clearTimeout(timer);
        resolve({ base: `http://127.0.0.1:${m[1]}`, output: () => out });
      }
    };
    proc.stdout?.on('data', onData);
    proc.stderr?.on('data', onData);
    proc.on('exit', (code) => reject(new Error(`서버가 끝남(${code}): ${out}`)));
  });
}

const item = (placeId: string, name: string) => ({
  placeId,
  place: { name, category: 'sight', city: '경주', address: null, lat: null, lng: null },
  date: '2026-12-05',
  from: null,
});

describe('⑦ 가짜 Claude 모드로 끝까지', () => {
  it('키 없이 저장 페이지로 결과, 걸음, 사진, 기록까지 나온다', async () => {
    const { base, output } = await startServer({ LOOKUP_FAKE_CLAUDE: '1', NEEDED_INVITE_CODE: CODE });
    const headers = { 'content-type': 'application/json', 'x-needed-invite': CODE };
    expect((await fetch(`${base}/api/health`)).status).toBe(200);

    const res = await fetch(`${base}/api/lookups`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ spaceId: SPACE, items: [item('gj-daereungwon', '대릉원·천마총'), item('gj-cheomseongdae', '첨성대')] }),
    });
    expect(res.status).toBe(200);
    const events = (await res.text())
      .split('\n\n')
      .map((b) => b.split('\n').find((l) => l.startsWith('data: ')))
      .filter((l): l is string => l !== undefined)
      .map((l) => JSON.parse(l.slice(6)) as StreamEvent);

    expect(events.at(-1)).toEqual({ type: 'batch-done', done: 2, failed: 0, stopped: 0 });
    const results = events.flatMap((e) => (e.type === 'result' ? [e.result] : []));
    expect(results).toHaveLength(2);
    for (const r of results) {
      expect(r.endedBy).toBe('reported');
      expect(r.fields.name?.status).toBe('verified');
      expect(r.fields.name?.sourceUrl).toMatch(/^https:\/\/tour\.gyeongju\.go\.kr\.test\/place\//);
      expect(Array.isArray(r.conflicts)).toBe(true);
    }

    const steps = events.flatMap((e) => (e.type === 'step' ? [e.step] : []));
    expect(steps.length).toBeGreaterThanOrEqual(4);
    const agentId = steps[0]?.agentId as string;
    const trail = (await (await fetch(`${base}/api/spaces/${SPACE}/agents/${agentId}/trail`, { headers })).json()) as { steps: TrailStep[] };
    // 대본마다 걸음 수가 다르다. 받은 step 이벤트와 저장소의 걸음이 같고 차례대로다
    const mine = steps.filter((s) => s.agentId === agentId);
    expect(trail.steps.map((s) => s.seq)).toEqual(mine.map((_, i) => i + 1));
    const shot = await fetch(`${base}/api/spaces/${SPACE}/shots/${trail.steps.find((st) => st.shotId !== null)?.shotId}`, { headers });
    expect(shot.status).toBe(200);
    const bytes = new Uint8Array(await shot.arrayBuffer());
    expect([bytes[0], bytes[1]]).toEqual([0xff, 0xd8]);

    // 같은 묶음에서 다시 부르면 짧은 보관에서 나온다
    const again = await fetch(`${base}/api/lookups`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ spaceId: SPACE, items: [item('gj-daereungwon', '대릉원·천마총')] }),
    });
    expect(await again.text()).toContain('"fromCache":true');

    const clear = await fetch(`${base}/api/spaces/${SPACE}/trail`, { method: 'DELETE', headers });
    expect(clear.status).toBe(200);

    const logs = readdirSync(logDir).flatMap((f) => readFileSync(join(logDir, f), 'utf8').trim().split('\n'));
    expect(logs).toHaveLength(2);
    expect(output()).not.toContain(CODE);
    expect(logs.join('\n')).not.toContain(CODE);
  }, 60_000);

  it('키도 가짜 모드도 없으면 no_ai로 거절한다', async () => {
    const { base, output } = await startServer({ NEEDED_INVITE_CODE: CODE });
    expect(output()).toContain('Claude 없음');
    const res = await fetch(`${base}/api/lookups`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-needed-invite': CODE },
      body: JSON.stringify({ spaceId: SPACE, items: [item('gj-daereungwon', '대릉원·천마총')] }),
    });
    expect(res.status).toBe(503);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('no_ai');
  }, 60_000);
});
