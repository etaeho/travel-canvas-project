// 막는 프록시(G15, 04의 5-1절 9). 브라우저가 route를 거치지 않고 내보내는 연결을 받아 모두 거절한다.
// 어떤 대상으로도 잇지 않는다.
import { readFileSync } from 'node:fs';
import net, { type AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BROWSER_LOCKDOWN_SWITCHES, lockdownArgs, startBlockingProxy, type BlockingProxy } from '../../src/browser/blocking-proxy';
import type { RequestEvent } from '../../src/deps';

let target: net.Server;
let targetPort = 0;
let targetHits = 0;
let proxy: BlockingProxy;
const events: RequestEvent[] = [];

beforeAll(async () => {
  target = net.createServer((socket) => {
    targetHits++;
    socket.destroy();
  });
  await new Promise<void>((resolve) => target.listen(0, '127.0.0.1', resolve));
  targetPort = (target.address() as AddressInfo).port;
  proxy = await startBlockingProxy((event) => events.push(event));
});
afterAll(async () => {
  await proxy.close();
  await new Promise<void>((resolve) => target.close(() => resolve()));
});

/** 프록시에 날 글을 보내고 받은 답 전체를 준다 */
function raw(text: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(proxy.port, '127.0.0.1', () => socket.write(text));
    let got = '';
    socket.on('data', (chunk) => {
      got += chunk.toString('latin1');
    });
    socket.on('close', () => resolve(got));
    socket.on('error', reject);
    setTimeout(() => {
      socket.destroy();
      resolve(got);
    }, 3000);
  });
}

describe('막는 프록시', () => {
  it('127.0.0.1에서만 듣는다', () => {
    expect(proxy.server).toBe(`http://127.0.0.1:${proxy.port}`);
  });

  it('CONNECT(웹소켓, https)는 거절하고 대상에 잇지 않는다', async () => {
    const before = targetHits;
    const answer = await raw(`CONNECT 127.0.0.1:${targetPort} HTTP/1.1\r\nHost: 127.0.0.1:${targetPort}\r\n\r\n`);
    expect(answer).toMatch(/^HTTP\/1\.1 403 /);
    expect(targetHits).toBe(before);
    expect(events).toContainEqual(
      expect.objectContaining({ url: `127.0.0.1:${targetPort}`, method: 'CONNECT', resourceType: 'proxy', outcome: 'aborted' }),
    );
  });

  it('보통 프록시 요청(http)도 거절하고 대상에 잇지 않는다', async () => {
    const before = targetHits;
    const answer = await raw(`GET http://127.0.0.1:${targetPort}/x HTTP/1.1\r\nHost: 127.0.0.1:${targetPort}\r\n\r\n`);
    expect(answer).toMatch(/^HTTP\/1\.1 403 /);
    expect(targetHits).toBe(before);
    expect(events).toContainEqual(
      expect.objectContaining({ url: `http://127.0.0.1:${targetPort}/x`, method: 'GET', resourceType: 'proxy', outcome: 'aborted' }),
    );
  });

  it('업그레이드 요청(프록시를 거치는 ws)도 거절한다', async () => {
    const before = targetHits;
    const answer = await raw(
      `GET http://127.0.0.1:${targetPort}/ws HTTP/1.1\r\nHost: 127.0.0.1:${targetPort}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n`,
    );
    expect(answer).not.toMatch(/^HTTP\/1\.1 101/);
    expect(targetHits).toBe(before);
  });

  it('주소의 비밀값은 가려서 알린다', async () => {
    await raw(`GET http://example.test/cb?card=4111111111111111 HTTP/1.1\r\nHost: example.test\r\n\r\n`);
    const event = events.find((e) => e.url.startsWith('http://example.test/cb'));
    expect(event).toBeDefined();
    expect(event?.url).not.toContain('4111111111111111');
  });

  it('바깥으로 잇는 코드가 없다(잇는 함수를 부르지 않는다)', () => {
    const source = readFileSync(fileURLToPath(new URL('../../src/browser/blocking-proxy.ts', import.meta.url)), 'utf8');
    for (const call of ['net.connect', 'createConnection', 'tls.connect', 'http.request', 'https.request', 'http.get', 'fetch(', 'dgram']) {
      expect(source, call).not.toContain(call);
    }
  });

  it('브라우저 인자: 이 프록시만 쓰고, 루프백도 거치게 하고, 프록시를 거치지 않는 UDP(WebRTC)를 끈다', () => {
    const args = lockdownArgs(proxy.server);
    expect(args).toContain(`--proxy-server=${proxy.server}`);
    expect(args).toContain('--proxy-bypass-list=<-loopback>');
    // 전체 Chromium과 창 숨김 브라우저(headless shell)의 스위치 이름이 다르다(2026-12-15 확인)
    expect(args).toContain('--webrtc-ip-handling-policy=disable_non_proxied_udp');
    expect(args).toContain('--force-webrtc-ip-handling-policy=disable_non_proxied_udp');
    expect(BROWSER_LOCKDOWN_SWITCHES).toEqual(['--proxy-server', '--proxy-bypass-list', '--webrtc-ip-handling-policy', '--force-webrtc-ip-handling-policy']);
  });

  it('닫으면 더 받지 않는다', async () => {
    const other = await startBlockingProxy(() => {});
    const port = other.port;
    await other.close();
    await expect(
      new Promise((resolve, reject) => {
        const socket = net.connect(port, '127.0.0.1', () => {
          socket.destroy();
          resolve('connected');
        });
        socket.on('error', reject);
      }),
    ).rejects.toThrow();
  });
});
