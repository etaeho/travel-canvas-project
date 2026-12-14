// Playwright 실행기의 바깥 네트워크 모드(routes 없음) 시험. 검수 지적(WT01~WT12)을 막는다.
// 실제 사이트에는 가지 않는다. 이 시험이 띄운 127.0.0.1 서버만 쓴다.
// 127.0.0.1은 내부망이라 원래 막힌다. 그래서 시험에서만 unsafeTestAllowHosts로 그 하나를 풀어 준다.
// 제품 코드는 이 값을 넘기지 않는다.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPlaywrightRunner, type PlaywrightRunner } from '../../src/browser/playwright-runner';
import type { RequestEvent } from '../../src/browser/runner';
import { fetchFollowingRedirects } from '../../src/browser/live-fetch';

let server: Server;
let base = '';
const hits: string[] = [];

const page = (body: string) =>
  `<!doctype html><html lang="ko"><head><meta charset="utf-8"></head><body>${body}</body></html>`;

beforeAll(async () => {
  server = createServer((req, res) => {
    const path = req.url ?? '/';
    hits.push(`${req.method} ${path}`);
    const send = (status: number, headers: Record<string, string>, body = '') => {
      res.writeHead(status, headers);
      res.end(body);
    };
    switch (path) {
      case '/ok':
        return send(200, { 'content-type': 'text/html; charset=utf-8' }, page('<p>도착한 페이지</p>'));
      case '/start': // 로그인으로 넘긴다
        return send(302, { location: '/login' });
      case '/hop': // 허용되는 곳으로 넘긴다
        return send(302, { location: `${base}/ok` });
      case '/internal': // 내부망 이름으로 넘긴다
        return send(302, { location: `http://meta.rebind.example.test:${port()}/secret` });
      case '/loop':
        return send(302, { location: '/loop' });
      case '/img-redirect': // 그림이 내부망으로 넘어간다
        return send(302, { location: 'http://169.254.169.254/latest/meta-data' });
      case '/with-img':
        return send(200, { 'content-type': 'text/html; charset=utf-8' }, page(`<p>그림</p><img src="${base}/img-redirect">`));
      case '/login':
        return send(200, { 'content-type': 'text/html; charset=utf-8' }, page('<p>로그인 페이지</p>'));
      default:
        return send(404, { 'content-type': 'text/plain' }, 'none');
    }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  base = `http://127.0.0.1:${port()}`;
});

function port() {
  return (server.address() as AddressInfo).port;
}

afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
});

/** 시험용 이름 풀이. 모르는 이름은 실패로 둔다(진짜 DNS로 가지 않는다) */
const fakeResolve = async (host: string): Promise<string[]> => {
  if (host.endsWith('rebind.example.test')) return ['10.0.0.7'];
  if (host === 'public.example.test') return ['93.184.216.34'];
  throw new Error(`시험에 없는 이름: ${host}`);
};

/** 경로에 login이 있으면 끊는다. 127.0.0.1 자체는 허용(시험 서버) */
const testGuard = (url: string) => !new URL(url).pathname.includes('login');

describe('Playwright 실행기: 바깥 네트워크 모드', () => {
  let runner: PlaywrightRunner;
  const events: RequestEvent[] = [];

  beforeAll(() => {
    runner = createPlaywrightRunner({
      resolve: fakeResolve,
      unsafeTestAllowHosts: ['127.0.0.1'],
      onRequest: (e) => events.push(e),
      navigationTimeoutMs: 10_000,
    });
  });

  afterAll(async () => {
    await runner.close();
  });

  const open = (id: string) => runner.openContext({ agentId: id, signal: new AbortController().signal });

  it('⑧ 서버가 3xx로 로그인 주소로 넘기면 넘긴 곳마다 검사해 끊는다', async () => {
    const ctx = await open('live-redirect');
    ctx.setNavigationGuard(testGuard);
    hits.length = 0;
    const raw = await ctx.perform({ kind: 'navigate', url: `${base}/start` });
    expect(raw.blockedNavigations).toContain(`${base}/login`);
    expect(raw.url).not.toContain('/login');
    // 로그인 페이지에는 요청이 가지 않았다
    expect(hits).toEqual(['GET /start']);
    await ctx.close();
  }, 30_000);

  it('⑧ 허용되는 곳으로 넘기면 따라가서 그 페이지를 보여 준다', async () => {
    const ctx = await open('live-hop');
    ctx.setNavigationGuard(testGuard);
    const raw = await ctx.perform({ kind: 'navigate', url: `${base}/hop` });
    expect(raw.error).toBeNull();
    expect(raw.blockedNavigations).toEqual([]);
    expect(raw.url).toBe(`${base}/ok`);
    expect((await ctx.visibleText()).text).toContain('도착한 페이지');
    await ctx.close();
  }, 30_000);

  it('⑧ 넘기기가 5번을 넘으면 끊는다', async () => {
    const ctx = await open('live-loop');
    ctx.setNavigationGuard(testGuard);
    hits.length = 0;
    const raw = await ctx.perform({ kind: 'navigate', url: `${base}/loop` });
    expect(raw.error).not.toBeNull();
    expect(hits.length).toBeLessThanOrEqual(6);
    await ctx.close();
  }, 30_000);

  it('⑧ 그림 같은 하위 요청도 넘긴 곳이 내부망이면 끊는다', async () => {
    const ctx = await open('live-img');
    ctx.setNavigationGuard(testGuard);
    const start = events.length;
    const raw = await ctx.perform({ kind: 'navigate', url: `${base}/with-img` });
    expect(raw.error).toBeNull();
    const mine = events.slice(start);
    expect(mine.find((e) => e.url === `${base}/img-redirect`)?.outcome).toBe('aborted');
    await ctx.close();
  }, 30_000);

  it('⑨ 이름이 내부망 IP로 풀리면 열지 않는다(문서)', async () => {
    const ctx = await open('live-dns');
    ctx.setNavigationGuard(testGuard);
    const url = `http://www.rebind.example.test:${port()}/ok`;
    const raw = await ctx.perform({ kind: 'navigate', url });
    expect(raw.blockedNavigations).toContain(url);
    expect(raw.url).not.toContain('rebind');
    await ctx.close();
  }, 30_000);

  it('⑨ 넘긴 곳의 이름이 내부망 IP로 풀리면 끊는다', async () => {
    const ctx = await open('live-dns-hop');
    ctx.setNavigationGuard(testGuard);
    const raw = await ctx.perform({ kind: 'navigate', url: `${base}/internal` });
    expect(raw.blockedNavigations).toContain(`http://meta.rebind.example.test:${port()}/secret`);
    await ctx.close();
  }, 30_000);
});

describe('fetchFollowingRedirects', () => {
  const res = (status: number, location: string | null = null) => ({ status, location, raw: `${status}`, dispose: async () => {} });

  it('⑧ 넘긴 곳마다 allow를 부르고, 끊으면 그 주소를 돌려준다', async () => {
    const asked: [string, string][] = [];
    const out = await fetchFollowingRedirects('https://a.example.test/x', {
      nonGet: false,
      first: async () => res(301, '/y'),
      next: async () => res(302, 'https://b.example.test/login'),
      allow: async (url, from) => {
        asked.push([url, from]);
        return !url.includes('login');
      },
    });
    expect(asked).toEqual([
      ['https://a.example.test/y', 'https://a.example.test/x'],
      ['https://b.example.test/login', 'https://a.example.test/y'],
    ]);
    expect(out).toEqual({ kind: 'blocked', blockedUrl: 'https://b.example.test/login' });
  });

  it('⑥ POST를 307·308로 넘기면 따라가지 않는다', async () => {
    const out = await fetchFollowingRedirects('https://a.example.test/x', {
      nonGet: true,
      first: async () => res(307, '/y'),
      next: async () => res(200),
      allow: async () => true,
    });
    expect(out).toEqual({ kind: 'failed', reason: 'method-redirect' });
  });
});
