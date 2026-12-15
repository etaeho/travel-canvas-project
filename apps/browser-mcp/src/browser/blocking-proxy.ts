// 막는 프록시(D17, G15, 04의 5-1절 9).
//
// Playwright의 요청 가로채기(route, routeWebSocket)를 거치지 않는 연결이 있다. 워커(전용·공유)의 웹소켓,
// 공유 워커의 fetch, 미리 잇기, 브라우저 자체의 요청이 그렇다. 브라우저가 이것을 바로 내보내면 주소 검사를 받지 않는다.
// 그래서 브라우저를 이 프록시로만 나가게 띄우고, 이 프록시는 받은 것을 모두 거절한다.
//  - 페이지 요청은 route가 서버에서 답하고, 페이지 웹소켓은 routeWebSocket이 서버에서 잇는다. 둘 다 여기로 오지 않는다.
//  - 여기로 오는 것은 모두 검사를 건너뛴 것이다. 어디로도 잇지 않는다. 이름도 풀지 않는다.
//  - 루프백 주소도 프록시를 거치게 한다(<-loopback>). Chromium은 기본으로 루프백을 프록시 없이 바로 잇는다.
//  - 프록시를 거치지 않는 UDP(WebRTC)를 끈다. 전체 Chromium과 창 숨김 브라우저의 스위치 이름이 달라 둘 다 넣는다.
import http from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import type { Duplex } from 'node:stream';
import { maskSecretText } from '@needed/browser-core';
import type { RequestEvent } from '../deps';

export interface BlockingProxy {
  /** 브라우저에 줄 프록시 주소. 늘 127.0.0.1이다 */
  readonly server: string;
  readonly port: number;
  close(): Promise<void>;
}

/** 막는 인자가 쓰는 스위치. 같은 스위치를 다른 곳에서 넣지 않는다 */
export const BROWSER_LOCKDOWN_SWITCHES = [
  '--proxy-server',
  '--proxy-bypass-list',
  '--webrtc-ip-handling-policy',
  '--force-webrtc-ip-handling-policy',
] as const;

/** 브라우저를 막는 프록시로만 나가게 하는 인자 */
export function lockdownArgs(server: string): string[] {
  return [
    `--proxy-server=${server}`,
    // 루프백도 프록시를 거친다
    '--proxy-bypass-list=<-loopback>',
    // 전체 Chromium(창이 보이는 모드)
    '--webrtc-ip-handling-policy=disable_non_proxied_udp',
    // 창 숨김 브라우저(headless shell)
    '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
  ];
}

const REFUSE = 'HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n';

/** 연결을 끊는다. 이미 닫혔으면 아무것도 하지 않는다 */
function refuseSocket(socket: Duplex): void {
  try {
    socket.end(REFUSE);
  } catch {
    // 이미 닫혔다
  }
  setTimeout(() => socket.destroy(), 1000).unref();
}

/**
 * 막는 프록시를 127.0.0.1의 빈 포트에 띄운다. 받은 것을 모두 거절하고 알린다.
 * 주소는 maskSecretText를 거쳐 알린다.
 */
export async function startBlockingProxy(onRefused: (event: RequestEvent) => void): Promise<BlockingProxy> {
  const report = (url: string, method: string) => {
    try {
      onRefused({ url: maskSecretText(url), method, resourceType: 'proxy', outcome: 'aborted', why: 'outside-route' });
    } catch {
      // 알림이 실패해도 거절은 한다
    }
  };
  const sockets = new Set<Socket>();
  const proxy = http.createServer((req, res) => {
    report(req.url ?? '', (req.method ?? 'GET').toUpperCase());
    res.writeHead(403, { 'content-length': '0', connection: 'close' });
    res.end();
    req.socket.destroySoon?.();
  });
  proxy.on('connection', (socket: Socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => {});
  });
  // 웹소켓·https는 CONNECT로 온다
  proxy.on('connect', (req: http.IncomingMessage, socket: Duplex) => {
    report(req.url ?? '', 'CONNECT');
    refuseSocket(socket);
  });
  // 프록시를 거치는 ws:// 업그레이드
  proxy.on('upgrade', (req: http.IncomingMessage, socket: Duplex) => {
    report(req.url ?? '', (req.method ?? 'GET').toUpperCase());
    refuseSocket(socket);
  });
  proxy.on('clientError', (_error, socket: Duplex) => socket.destroy());
  await new Promise<void>((resolve, reject) => {
    proxy.once('error', reject);
    proxy.listen(0, '127.0.0.1', () => {
      proxy.off('error', reject);
      resolve();
    });
  });
  const port = (proxy.address() as AddressInfo).port;
  return {
    server: `http://127.0.0.1:${port}`,
    port,
    close: () =>
      new Promise<void>((resolve) => {
        for (const socket of sockets) socket.destroy();
        proxy.close(() => resolve());
      }),
  };
}
