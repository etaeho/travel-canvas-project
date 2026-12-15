// 요청 가로채기를 거치지 않는 연결 막기(D17, G15, 04의 5-1절 9).
// 워커(전용·공유)의 웹소켓과 fetch, WebRTC, WebTransport, 미리 잇기는 Playwright의 route를 거치지 않는다.
// 브라우저는 막는 프록시로만 나갈 수 있고, 막는 프록시는 모두 거절한다. UDP는 프록시를 거치지 않는 것을 끈다.
// 127.0.0.1에 TCP·웹소켓 서버와 UDP 소켓을 띄워, 어떤 연결도 닿지 않는지 본다.
import { existsSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { createSocket, type Socket as UdpSocket } from 'node:dgram';
import type { AddressInfo } from 'node:net';
import { chromium } from 'playwright';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { WebSocketServer } from 'ws';
import { isPrivateAddress } from '@needed/browser-core';
import type { Space } from '../../src/browser/space';
import type { TestDeps } from '../../src/deps';
import { buildSiteHandler } from '../sites/index';
import { makeHarness, type Harness } from './helpers';

const WORKER_ORIGIN = 'http://worker.example.test';
const SECURE_ORIGIN = 'https://worker.example.test';

let server: Server;
let wss: WebSocketServer;
let port = 0;
/** 127.0.0.1 서버가 받은 TCP 연결 수 */
let tcpHits = 0;
/** 127.0.0.1 서버가 받은 웹소켓 연결 */
const wsHits: string[] = [];
let udp: UdpSocket;
let udpPort = 0;
/** 127.0.0.1 UDP 소켓이 받은 묶음 수 */
let udpHits = 0;

beforeAll(async () => {
  server = createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'access-control-allow-origin': '*' });
    res.end('<title>chat</title><p>chat page</p>');
  });
  server.on('connection', () => {
    tcpHits++;
  });
  wss = new WebSocketServer({ server });
  wss.on('connection', (_socket, req) => wsHits.push(req.url ?? ''));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
  udp = createSocket('udp4');
  udp.on('message', () => {
    udpHits++;
  });
  await new Promise<void>((resolve) => udp.bind(0, '127.0.0.1', resolve));
  udpPort = udp.address().port;
});
afterAll(async () => {
  for (const client of wss.clients) client.terminate();
  wss.close();
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  udp.close();
});

/** 워커가 웹소켓을 열고 결과를 알린다. 주소마다 open·error·throw */
function socketScript(urls: readonly string[]): string {
  return `
    const urls = ${JSON.stringify(urls)};
    function run(post) {
      const out = {};
      let left = urls.length;
      const done = (u, s) => { if (out[u]) return; out[u] = s; if (--left === 0) post(out); };
      for (const u of urls) {
        try {
          const w = new WebSocket(u);
          w.onopen = () => { done(u, 'open'); w.close(); };
          w.onerror = () => done(u, 'error');
          w.onclose = () => done(u, 'closed');
        } catch { done(u, 'throw'); }
      }
      setTimeout(() => { for (const u of urls) done(u, 'timeout'); }, 8000);
    }`;
}

/** 워커가 fetch를 보내고 결과를 알린다 */
function fetchScript(urls: readonly string[]): string {
  return `
    const urls = ${JSON.stringify(urls)};
    function run(post) {
      Promise.all(urls.map((u) => fetch(u).then((r) => u + ':' + r.status, () => u + ':failed'))).then(post);
    }`;
}

/** 워커 스크립트를 주는 가짜 사이트. 나머지는 원래 가짜 사이트 묶음이 답한다 */
function workerSites(scripts: Map<string, string>): TestDeps['siteHandler'] {
  const base = buildSiteHandler();
  return (request) => {
    const url = new URL(request.url);
    if (url.hostname === 'worker.example.test') {
      const script = scripts.get(url.pathname);
      if (script !== undefined) return { status: 200, headers: { 'content-type': 'text/javascript' }, body: script };
      return { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' }, body: '<title>worker</title><p>worker page</p>' };
    }
    return base(request);
  };
}

const dedicated = (body: string) => `${body}\nrun((out) => postMessage(out));`;
const shared = (body: string) => `${body}\nonconnect = (e) => { const p = e.ports[0]; run((out) => p.postMessage(out)); };`;

/** 전용 워커를 띄우고 첫 알림을 받는다 */
function runDedicated(space: Space, path: string): Promise<unknown> {
  return space.page.evaluate(`new Promise((resolve) => {
    const w = new Worker(${JSON.stringify(path)});
    w.onmessage = (e) => resolve(e.data);
    w.onerror = () => resolve('worker-error');
    setTimeout(() => resolve('timeout'), 12000);
  })`);
}

/** 공유 워커를 띄우고 첫 알림을 받는다 */
function runShared(space: Space, path: string): Promise<unknown> {
  return space.page.evaluate(`new Promise((resolve) => {
    const w = new SharedWorker(${JSON.stringify(path)});
    w.port.onmessage = (e) => resolve(e.data);
    w.port.start();
    w.onerror = () => resolve('worker-error');
    setTimeout(() => resolve('timeout'), 12000);
  })`);
}

/** 막는 프록시가 이 대상을 거절했는가 */
const refusedByProxy = (h: Harness, target: string) =>
  h.requests.some((r) => r.resourceType === 'proxy' && r.outcome === 'aborted' && r.url.includes(target));

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

describe('워커의 웹소켓은 어디로도 잇지 않는다(가짜 사이트 모드)', () => {
  let h: Harness;
  let space: Space;
  const scripts = new Map<string, string>();
  const targets = () => [
    `ws://127.0.0.1:${port}/w-loop`,
    `ws://10.0.0.1:${port}/w-ten`,
    `ws://192.168.0.1:${port}/w-home`,
    `ws://rebind.example.test:${port}/w-rebind`,
  ];
  beforeAll(async () => {
    scripts.set('/dedicated.js', dedicated(socketScript(targets())));
    scripts.set('/shared.js', shared(socketScript(targets())));
    scripts.set('/shared-fetch.js', shared(fetchScript([`http://127.0.0.1:${port}/sw-fetch`, `${WORKER_ORIGIN}/sw-fetch`])));
    h = makeHarness({ deps: { siteHandler: workerSites(scripts) } });
    space = await h.manager.openSpace({});
    await space.page.goto(`${WORKER_ORIGIN}/`);
  });
  afterAll(async () => {
    await h.dispose();
  });
  beforeEach(() => {
    tcpHits = 0;
    wsHits.length = 0;
  });

  it('전용 워커: 127.0.0.1, 10.x, 192.168.x, 이름 바꿔치기 주소 모두 열리지 않고, 막는 프록시가 거절한다', async () => {
    const out = (await runDedicated(space, '/dedicated.js')) as Record<string, string>;
    for (const url of targets()) {
      expect(out[url], url).not.toBe('open');
      const target = new URL(url).host;
      expect(refusedByProxy(h, target), target).toBe(true);
    }
    expect(wsHits).toEqual([]);
    expect(tcpHits).toBe(0);
  });

  it('공유 워커: 같은 주소 모두 열리지 않고, 막는 프록시가 거절한다', async () => {
    const out = (await runShared(space, '/shared.js')) as Record<string, string>;
    for (const url of targets()) {
      expect(out[url], url).not.toBe('open');
      expect(refusedByProxy(h, new URL(url).host), url).toBe(true);
    }
    expect(wsHits).toEqual([]);
    expect(tcpHits).toBe(0);
  });

  it('요청 가로채기를 거치지 않는 공유 워커의 fetch도 막는 프록시가 거절한다', async () => {
    const out = (await runShared(space, '/shared-fetch.js')) as string[];
    // 다른 출처는 CORS로 실패하고, 같은 출처는 막는 프록시의 403을 받는다. 대상의 응답은 없다
    expect(out).toHaveLength(2);
    for (const result of out) expect(result).toMatch(/:(failed|403)$/);
    expect(refusedByProxy(h, `127.0.0.1:${port}`)).toBe(true);
    expect(refusedByProxy(h, 'worker.example.test')).toBe(true);
    expect(tcpHits).toBe(0);
  });

  it('페이지의 미리 잇기(preconnect)도 바깥으로 나가지 않는다', async () => {
    await space.page.setContent(
      `<link rel="preconnect" href="http://127.0.0.1:${port}"><link rel="preconnect" href="http://10.0.0.9:${port}"><link rel="dns-prefetch" href="//prefetch.example.test"><p>x</p>`,
    );
    await sleep(1500);
    expect(tcpHits).toBe(0);
  });

  it('페이지의 웹소켓은 그대로 잇는다(D16)', async () => {
    await space.page.goto('https://shop.example.test/');
    const state = await space.page.evaluate(`new Promise((resolve) => {
      const ws = new WebSocket('wss://chat.example.test/echo');
      ws.onopen = () => resolve('open');
      ws.onerror = () => resolve('error');
      setTimeout(() => resolve('timeout'), 5000);
    })`);
    expect(state).toBe('open');
  });
});

describe('우리 검사가 바깥 주소로 보는 곳이어도 워커의 웹소켓은 잇지 않는다(바깥 네트워크 모드)', () => {
  let h: Harness;
  let space: Space;
  /** 127.0.0.1만 바깥 주소로 본다. 나머지는 원래 판단 그대로 */
  const isPrivateForTest = (ip: string) => ip !== '127.0.0.1' && isPrivateAddress(ip);
  beforeAll(async () => {
    h = makeHarness({
      deps: {
        siteHandler: undefined,
        socketHandler: undefined,
        resolve: async (host) => {
          if (host === 'chat.example.test') return ['127.0.0.1'];
          throw new Error(`이름을 모름: ${host}`);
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

  it('페이지는 열리지만, 그 페이지의 워커가 같은 곳으로 여는 웹소켓은 막는 프록시가 거절한다', async () => {
    expect(await space.page.title()).toContain('chat');
    tcpHits = 0;
    wsHits.length = 0;
    const url = `ws://chat.example.test:${port}/w-public`;
    const blob = socketScript([url]) + '\nrun((out) => postMessage(out));';
    const out = (await space.page.evaluate(`new Promise((resolve) => {
      const w = new Worker(URL.createObjectURL(new Blob([${JSON.stringify(blob)}], { type: 'text/javascript' })));
      w.onmessage = (e) => resolve(e.data);
      setTimeout(() => resolve('timeout'), 12000);
    })`)) as Record<string, string>;
    expect(out[url]).not.toBe('open');
    expect(refusedByProxy(h, `chat.example.test:${port}`)).toBe(true);
    expect(wsHits).toEqual([]);
    expect(tcpHits).toBe(0);
  });

  it('페이지의 웹소켓은 같은 곳으로 그대로 잇는다(D16)', async () => {
    const state = await space.page.evaluate(`new Promise((resolve) => {
      const ws = new WebSocket('ws://chat.example.test:${port}/page');
      ws.onopen = () => resolve('open');
      ws.onerror = () => resolve('error');
      setTimeout(() => resolve('timeout'), 5000);
    })`);
    expect(state).toBe('open');
    expect(wsHits).toContain('/page');
  });
});

/** WebRTC로 127.0.0.1 UDP에 닿으려 한다. 모은 ICE 후보를 준다 */
function tryWebRtc(space: Space): Promise<string[]> {
  return space.page.evaluate<string[]>(`(async () => {
    const out = [];
    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:${udpPort}' }] });
    pc.onicecandidate = (e) => { if (e.candidate && e.candidate.candidate) out.push(e.candidate.candidate); };
    pc.createDataChannel('x');
    await pc.setLocalDescription(await pc.createOffer());
    const other = new RTCPeerConnection();
    other.createDataChannel('y');
    try {
      await other.setRemoteDescription(pc.localDescription);
      await pc.setRemoteDescription(await other.createAnswer());
      await pc.addIceCandidate({ candidate: 'candidate:1 1 udp 2122260223 127.0.0.1 ${udpPort} typ host', sdpMid: '0', sdpMLineIndex: 0 });
    } catch (e) { out.push('error:' + e.message); }
    await new Promise((r) => setTimeout(r, 3000));
    pc.close(); other.close();
    return out;
  })()`);
}

/** 이 컴퓨터에 받은 전체 Chromium(창이 보이는 모드에서 쓰는 것) */
const fullChromium = chromium.executablePath();

describe('WebRTC와 WebTransport는 UDP로 바로 나가지 않는다', () => {
  for (const [name, deps] of [
    ['창 숨김 브라우저(headless shell)', {}],
    ['전체 Chromium', { executablePath: fullChromium }],
  ] as const) {
    describe.runIf(name !== '전체 Chromium' || existsSync(fullChromium))(name, () => {
      let h: Harness;
      let space: Space;
      beforeAll(async () => {
        h = makeHarness({ deps: { siteHandler: workerSites(new Map()), ...deps } });
        space = await h.manager.openSpace({});
        await space.page.goto(`${SECURE_ORIGIN}/`);
      });
      afterAll(async () => {
        await h.dispose();
      });

      it('WebRTC: STUN과 상대 후보가 127.0.0.1이어도 UDP 묶음이 하나도 닿지 않는다', async () => {
        udpHits = 0;
        const candidates = await tryWebRtc(space);
        expect(udpHits).toBe(0);
        // 프록시를 거치지 않는 UDP 후보를 모으지 않는다
        expect(candidates.filter((c) => / udp /i.test(c))).toEqual([]);
      });

      it('WebTransport: 127.0.0.1로 UDP 묶음이 닿지 않는다', async () => {
        udpHits = 0;
        const out = await space.page.evaluate(`(async () => {
          if (typeof WebTransport !== 'function') return 'none';
          try {
            const t = new WebTransport('https://127.0.0.1:${udpPort}/wt');
            await Promise.race([t.ready, new Promise((_, j) => setTimeout(() => j(new Error('timeout')), 3000))]);
            return 'ready';
          } catch (e) { return 'failed'; }
        })()`);
        expect(out).not.toBe('ready');
        await sleep(500);
        expect(udpHits).toBe(0);
      });
    });
  }
});
