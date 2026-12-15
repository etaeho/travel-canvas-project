// 웹소켓 시험, 바깥 네트워크 모드(D16, 04의 5-1절 7).
// 127.0.0.1에 작은 HTTP·웹소켓 서버를 띄우고, 시험 이름이 그곳으로 풀리게 한다.
// 내부망 판단은 이 시험에서만 127.0.0.1을 바깥 주소로 보게 바꾼다(코드로만 넣는 TestDeps).
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket, { WebSocketServer } from 'ws';
import { isPrivateAddress } from '@needed/browser-core';
import type { Space } from '../../src/browser/space';
import { pinnedSocketConnector } from '../../src/browser/websocket';
import { makeHarness, type Harness } from './helpers';

let server: Server;
let wss: WebSocketServer;
let port = 0;
/** 서버가 받은 웹소켓 연결 */
const conns: { url: string; host: string; origin: string; cookie: string }[] = [];
/** 서버가 받은 글 */
const got: string[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'set-cookie': 'sid=abc; Path=/; Max-Age=600' });
    res.end('<title>chat</title><p>chat page</p>');
  });
  wss = new WebSocketServer({ server });
  wss.on('connection', (socket, req) => {
    conns.push({ url: req.url ?? '', host: req.headers.host ?? '', origin: req.headers.origin ?? '', cookie: req.headers.cookie ?? '' });
    socket.send('hello');
    socket.on('message', (data, isBinary) => {
      const text = isBinary ? Buffer.from(data as Buffer).toString('utf8') : data.toString();
      got.push(text);
      socket.send(`echo:${text}`);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});
afterAll(async () => {
  for (const client of wss.clients) client.terminate();
  wss.close();
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

/** 127.0.0.1만 바깥 주소로 본다. 나머지는 원래 판단 그대로 */
const isPrivateForTest = (ip: string) => ip !== '127.0.0.1' && isPrivateAddress(ip);

/** 페이지에서 웹소켓을 열고 글 하나를 보낸 뒤, 받은 글과 끝 상태를 준다 */
function talk(space: Space, url: string, send = 'ping'): Promise<{ state: string; got: string[] }> {
  return space.page.evaluate<{ state: string; got: string[] }>(`new Promise((resolve) => {
    const got = [];
    let state = 'pending';
    const ws = new WebSocket(${JSON.stringify(url)});
    const finish = () => resolve({ state, got });
    ws.onopen = () => { state = 'open'; ws.send(${JSON.stringify(send)}); };
    ws.onmessage = (e) => { got.push(String(e.data)); if (got.length >= 2) { ws.close(); finish(); } };
    ws.onclose = () => { if (state !== 'open') state = 'closed'; finish(); };
    setTimeout(finish, 5000);
  })`);
}

describe('바깥 네트워크 모드 웹소켓: 검사한 IP로만 잇는다', () => {
  let h: Harness;
  let space: Space;
  let clock = 1_000_000;
  /** 이름 → 풀이 답. 시험 중에 바꾼다 */
  const answers = new Map<string, string[]>([
    ['chat.example.test', ['127.0.0.1']],
    ['rebind.example.test', ['127.0.0.1']],
    ['mixed.example.test', ['127.0.0.1', '10.0.0.5']],
    ['inside.example.test', ['192.168.0.10']],
  ]);
  const resolveCalls = new Map<string, number>();
  beforeAll(async () => {
    h = makeHarness({
      deps: {
        siteHandler: undefined,
        socketHandler: undefined,
        now: () => clock,
        resolve: async (host) => {
          resolveCalls.set(host, (resolveCalls.get(host) ?? 0) + 1);
          const answer = answers.get(host);
          if (!answer) throw new Error(`이름을 모름: ${host}`);
          // 이름 바꿔치기: 처음 한 번만 바깥 주소, 그 뒤로는 내부망
          if (host === 'rebind.example.test') answers.set(host, ['10.0.0.5']);
          return answer;
        },
        isPrivateAddress: isPrivateForTest,
      },
    });
    space = await h.manager.openSpace({});
    await space.page.goto(`http://chat.example.test:${port}/`);
  });
  afterAll(async () => {
    await h.dispose();
  });

  it('바깥 이름의 웹소켓은 열리고 양쪽으로 글이 오간다. 원래 이름·출처·쿠키를 보낸다', async () => {
    const out = await talk(space, `ws://chat.example.test:${port}/room`, 'ping');
    expect(out).toEqual({ state: 'open', got: ['hello', 'echo:ping'] });
    expect(got).toContain('ping');
    const conn = conns.find((c) => c.url === '/room');
    expect(conn).toMatchObject({ host: `chat.example.test:${port}`, origin: `http://chat.example.test:${port}` });
    expect(conn?.cookie).toContain('sid=abc');
  });

  it('이름을 다시 풀지 않는다. 처음 검사한 IP로 잇고, 기억한 시간이 지나 내부망으로 바뀌면 끊는다', async () => {
    const out = await talk(space, `ws://rebind.example.test:${port}/rebind`);
    expect(out.state).toBe('open');
    expect(conns.some((c) => c.url === '/rebind' && c.host === `rebind.example.test:${port}`)).toBe(true);
    expect(resolveCalls.get('rebind.example.test')).toBe(1);
    clock += 60_000;
    const before = conns.length;
    const again = await talk(space, `ws://rebind.example.test:${port}/rebind2`);
    expect(again.state).not.toBe('open');
    expect(conns.length).toBe(before);
    expect(h.requests.some((r) => r.url === `ws://rebind.example.test:${port}/rebind2` && r.why === 'private-address')).toBe(true);
  });

  it('내부망 IP, localhost, 내부망이 섞인 이름은 잇지 않는다', async () => {
    const before = conns.length;
    for (const url of [
      `ws://127.0.0.1:${port}/direct`,
      `ws://localhost:${port}/local`,
      `ws://10.0.0.1:${port}/ten`,
      `ws://mixed.example.test:${port}/mixed`,
      `ws://inside.example.test:${port}/inside`,
    ]) {
      const out = await talk(space, url);
      expect(out.state, url).not.toBe('open');
      expect(h.requests.some((r) => r.url === url && r.resourceType === 'websocket' && r.why === 'private-address'), url).toBe(true);
    }
    expect(conns.length).toBe(before);
  });

  it('페이지가 Playwright 흉내 웹소켓의 직접 잇기를 부를 수 없다', async () => {
    const out = await space.page.evaluate<string[]>(`(() => {
      const ws = new WebSocket('ws://chat.example.test:${port}/native');
      const out = [];
      for (const name of ['_apiPassThrough', '_apiConnect']) {
        try { ws[name](); out.push(name + ':ran'); } catch { out.push(name + ':threw'); }
      }
      try { globalThis.__pwWebSocketDispatch && globalThis.__pwWebSocketDispatch({ id: ws._id, type: 'passthrough' }); out.push('dispatch:ran'); } catch { out.push('dispatch:threw'); }
      ws.close();
      return out;
    })()`);
    expect(out).toContain('_apiPassThrough:threw');
    expect(out).toContain('_apiConnect:threw');
  });
});

describe('이은 상대 주소 다시 보기', () => {
  it('이은 상대 주소가 내부망이면 핸드셰이크 전에 끊는다', async () => {
    const before = conns.length;
    const socket = new WebSocket(`ws://chat.example.test:${port}/after-connect`, {
      createConnection: pinnedSocketConnector({ address: '127.0.0.1', hostname: 'chat.example.test', secure: false, isPrivate: () => true }),
    });
    const result = await new Promise<string>((resolve) => {
      socket.on('open', () => resolve('open'));
      socket.on('error', () => resolve('error'));
    });
    expect(result).toBe('error');
    expect(conns.length).toBe(before);
  });
});
