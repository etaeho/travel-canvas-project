// 바깥 네트워크 모드 시험(검수 지적 3). 127.0.0.1에 작은 서버를 띄우고, 시험 이름이 그곳으로 풀리게 한다.
// 내부망 판단은 이 시험에서만 127.0.0.1을 바깥 주소로 보게 바꾼다(코드로만 넣는 TestDeps).
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isPrivateAddress } from '@needed/browser-core';
import type { Space } from '../../src/browser/space';
import { makeHarness, type Harness } from './helpers';

let server: Server;
let port = 0;
const hits: { url: string; host: string; cookie: string }[] = [];

function handle(req: IncomingMessage, res: import('node:http').ServerResponse) {
  hits.push({ url: req.url ?? '', host: req.headers.host ?? '', cookie: req.headers.cookie ?? '' });
  const html = (body: string, extra: Record<string, string> = {}) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', ...extra });
    res.end(body);
  };
  switch (req.url) {
    case '/':
      return html('<title>bank</title><p>local bank page</p>', { 'set-cookie': 'sid=abc; Path=/; Max-Age=600' });
    case '/me':
      return html('<title>me</title><p>me page</p>');
    case '/to-private':
      res.writeHead(302, { location: 'http://10.0.0.7/' });
      return res.end();
    default:
      res.writeHead(404);
      return res.end();
  }
}

beforeAll(async () => {
  server = createServer(handle);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});
afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

/** 끊길 이동. 오류 화면을 다 열 때까지 기다린다. 다음 이동이 끼어들지 않게 */
async function gotoBlocked(space: Space, url: string): Promise<unknown> {
  const errorPage = space.page
    .waitForEvent('framenavigated', { predicate: (f) => f.url().startsWith('chrome-error:'), timeout: 3000 })
    .catch(() => null);
  const error = await space.page.goto(url).then(
    () => null,
    (e: unknown) => e,
  );
  await errorPage;
  await space.page.waitForLoadState('load').catch(() => {});
  return error;
}

/** 127.0.0.1만 바깥 주소로 본다. 나머지는 원래 판단 그대로 */
const isPrivateForTest = (ip: string) => ip !== '127.0.0.1' && isPrivateAddress(ip);

describe('바깥 네트워크 모드: 검사한 IP로만 잇는다', () => {
  let h: Harness;
  let space: Space;
  let clock = 1_000_000;
  /** 이름 풀이 답. 시험 중에 바꾼다 */
  let answer = ['127.0.0.1'];
  let resolveCalls = 0;
  beforeAll(async () => {
    h = makeHarness({
      deps: {
        siteHandler: undefined,
        now: () => clock,
        resolve: async (host) => {
          resolveCalls++;
          if (host === 'bank.example.test') return answer;
          throw new Error(`이름을 모름: ${host}`);
        },
        isPrivateAddress: isPrivateForTest,
      },
    });
    space = await h.manager.openSpace({});
  });
  afterAll(async () => {
    await h.dispose();
  });

  it('이름을 다시 풀지 않고 검사한 IP로 잇는다(시스템 이름 풀이로는 갈 수 없는 이름)', async () => {
    await space.page.goto(`http://bank.example.test:${port}/`);
    expect(await space.page.evaluate<string>('document.body.innerText')).toContain('local bank page');
    expect(hits.some((h) => h.url === '/' && h.host === `bank.example.test:${port}`)).toBe(true);
  });

  it('브라우저 쿠키를 함께 보낸다', async () => {
    await space.page.goto(`http://bank.example.test:${port}/me`);
    expect(hits.find((h) => h.url === '/me')?.cookie).toContain('sid=abc');
  });

  it('기억한 시간이 지난 뒤 이름이 내부망으로 바뀌면 끊는다', async () => {
    clock += 60_000;
    answer = ['10.0.0.5'];
    const before = hits.length;
    const error = await gotoBlocked(space, `http://bank.example.test:${port}/me`);
    expect(error).not.toBeNull();
    expect(hits.length).toBe(before);
    answer = ['127.0.0.1'];
    clock += 60_000;
  });

  it('넘긴 곳이 내부망이면 끊는다', async () => {
    const error = await gotoBlocked(space, `http://bank.example.test:${port}/to-private`);
    expect(error).not.toBeNull();
    expect(h.requests.some((r) => r.url.endsWith('/to-private') && r.outcome === 'aborted')).toBe(true);
    expect(resolveCalls).toBeGreaterThan(0);
  });

  it('웹소켓은 바깥 네트워크 모드에서도 잇지 않는다(브라우저가 이름을 다시 풀기 때문)', async () => {
    await space.page.goto(`http://bank.example.test:${port}/`);
    const state = await space.page.evaluate<string>(
      `new Promise((resolve) => { const ws = new WebSocket('ws://bank.example.test:${port}/ws'); ws.onopen = () => resolve('open'); ws.onclose = () => resolve('closed'); ws.onerror = () => resolve('error'); })`,
    );
    expect(state).not.toBe('open');
    expect(h.requests.some((r) => r.resourceType === 'websocket' && r.outcome === 'aborted' && r.why === 'websocket')).toBe(true);
  });
});
