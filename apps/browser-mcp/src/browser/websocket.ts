// 웹소켓 잇기(D16, 04의 5-1절 7).
//
// Playwright의 connectToServer는 브라우저가 이름을 다시 풀어 잇는다. 그러면 검사한 뒤 이름의 답을
// 내부망으로 바꾸는 일(DNS rebinding)을 막을 수 없다. 그래서 브라우저가 잇지 않고 서버가 잇는다.
//  - 페이지 쪽: page.routeWebSocket으로 받는다. 브라우저는 바깥으로 나가지 않는다.
//  - 바깥 쪽: ws 패키지로 잇는다. 이름을 풀지 않고 검사한 IP로 바로 잇는다(pinnedSocketConnector).
//  - 글은 서버가 옮긴다. 페이지가 보내는 글은 다른 사이트로 흘려보내기 검사를 거친다.
// 주소 검사, 이름 풀이 검사, 쉬는 사이트, 사이트 간격은 페이지 요청과 같다(network.ts가 넘긴다).
// 글 내용은 어디에도 남기지 않는다. 기록에는 주소만 maskSecretText를 거쳐 넣는다.
import net, { isIP } from 'node:net';
import tls from 'node:tls';
import type { Duplex } from 'node:stream';
import type { Page, WebSocketRoute } from 'playwright';
import WebSocket from 'ws';
import { maskSecretText, type RateLimiter } from '@needed/browser-core';
import type { FakeSocketHandler, RequestEvent } from '../deps';

/** 웹소켓 글 하나의 상한. 넘으면 끊는다 */
export const MAX_SOCKET_MESSAGE_BYTES = 16 * 1024 * 1024;

export interface PinnedSocketOptions {
  /** 이름 풀이로 검사를 마친 IP. 이 주소로만 잇는다 */
  address: string;
  /** 원래 이름. TLS 인증서와 SNI에 쓴다 */
  hostname: string;
  secure: boolean;
  /** 이은 상대 주소를 다시 볼 때 쓴다. 내부망이면 참 */
  isPrivate(ip: string): boolean;
}

const bare = (ip: string) => ip.replace(/^\[(.*)\]$/, '$1').replace(/^::ffff:/, '');

/**
 * ws 패키지의 createConnection. 이름을 풀지 않고 검사한 IP로 바로 잇는다.
 * 이은 뒤 상대 주소가 그 IP인지, 내부망이 아닌지 한 번 더 본다. 아니면 핸드셰이크를 보내기 전에 끊는다.
 */
export function pinnedSocketConnector(options: PinnedSocketOptions): (opts: { port?: number | string | null }) => Duplex {
  return (opts) => {
    const port = Number(opts.port);
    const host = bare(options.address);
    const name = bare(options.hostname);
    const socket = options.secure
      ? tls.connect({ host, port, ALPNProtocols: ['http/1.1'], ...(isIP(name) ? {} : { servername: name }) })
      : net.connect({ host, port });
    socket.once('connect', () => {
      const remote = bare(socket.remoteAddress ?? '');
      if (remote !== host || options.isPrivate(remote)) socket.destroy(new Error('검사하지 않은 주소로 이어졌습니다'));
    });
    return socket;
  };
}

export interface SocketGuardOptions {
  /** 가짜 사이트 모드. 바깥으로 나가지 않는다 */
  fake: boolean;
  socketHandler?: FakeSocketHandler;
  /** 내부망·스킴 검사와 이름 풀이 검사. 통과하면 이을 IP. http(s) 주소를 받는다 */
  checkHost(httpUrl: string): Promise<string | null>;
  isPrivate(ip: string): boolean;
  limiter: RateLimiter;
  isAiActing(page: Page): boolean;
  /** 페이지가 보내는 글을 보내도 되는가. 거짓이면 그 글을 버린다 */
  allowFrame(page: Page, url: string, text: string): boolean;
  /** 핸드셰이크에 붙일 머리글(출처, 쿠키, 브라우저 이름) */
  headers(page: Page, url: string): Promise<Record<string, string>>;
  report(event: RequestEvent): void;
  timeoutMs: number;
}

function toBuffer(data: WebSocket.RawData): Buffer {
  if (Buffer.isBuffer(data)) return data;
  if (Array.isArray(data)) return Buffer.concat(data);
  return Buffer.from(data);
}

/** 보낼 수 있는 닫기 코드인가 */
const sendableCode = (code: number | undefined): code is number => code === 1000 || (code !== undefined && code >= 3000 && code <= 4999);

/** 페이지의 웹소켓 하나를 처리한다. 검사를 통과하면 바깥과 잇고(가짜 사이트 모드는 가짜 서버와) 글을 옮긴다 */
export async function handleWebSocket(route: WebSocketRoute, page: Page, o: SocketGuardOptions): Promise<void> {
  const url = route.url();
  const report = (outcome: RequestEvent['outcome'], why?: string) =>
    o.report({ url: maskSecretText(url), method: 'GET', resourceType: 'websocket', outcome, ...(why ? { why } : {}) });
  const refuse = async (why: string) => {
    report('aborted', why);
    await route.close({ code: 1008, reason: 'blocked' }).catch(() => {});
  };

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return refuse('bad-url');
  }
  if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') return refuse('scheme');
  const secure = parsed.protocol === 'wss:';
  // 1. 내부망·스킴·이름 풀이 검사. 페이지 요청과 같은 검사를 http(s) 주소로 바꿔 한다
  const address = await o.checkHost(`${secure ? 'https:' : 'http:'}${url.slice(parsed.protocol.length)}`);
  if (address === null) return refuse('private-address');
  // 2. 쉬는 사이트는 잇지 않는다. AI 동작 중에 연 웹소켓은 사이트 간격과 하루 수를 거친다
  const host = parsed.hostname.toLowerCase();
  if (o.limiter.isBlocked(host)) return refuse('limit:blocked');
  if (o.isAiActing(page)) {
    const slot = await o.limiter.acquire(host);
    if (!slot.ok) return refuse(`limit:${slot.reason}`);
  }

  // 3. 페이지가 보내는 글. 다른 사이트에서 읽은 값이 들어 있으면 버린다. 글은 남기지 않는다
  const outgoing = (message: string | Buffer): boolean => {
    const text = typeof message === 'string' ? message : message.toString('utf8');
    if (o.allowFrame(page, url, text)) return true;
    report('aborted', 'cross-site-data');
    return false;
  };
  const toPage = (message: string | Buffer) => {
    try {
      route.send(message);
    } catch {
      // 페이지 쪽이 닫혔다
    }
  };

  if (o.fake) {
    const fake = o.socketHandler?.({ url, protocols: route.protocols() }) ?? null;
    if (!fake) return refuse('missing');
    route.onMessage((message) => {
      if (outgoing(message)) fake.onMessage(message, toPage);
    });
    route.onClose(() => {});
    report('fulfilled');
    fake.onOpen?.(toPage);
    return;
  }

  // 4. 바깥과 잇는다. 검사한 IP로만 잇고, 넘기기는 따라가지 않는다
  let headers: Record<string, string> = {};
  try {
    headers = await o.headers(page, url);
  } catch {
    headers = {};
  }
  let upstream: WebSocket;
  try {
    upstream = new WebSocket(url, route.protocols(), {
      headers,
      createConnection: pinnedSocketConnector({ address, hostname: parsed.hostname, secure, isPrivate: o.isPrivate }) as never,
      followRedirects: false,
      handshakeTimeout: o.timeoutMs,
      maxPayload: MAX_SOCKET_MESSAGE_BYTES,
    });
  } catch {
    return refuse('failed');
  }
  // 오류는 닫기로 이어진다. 듣지 않으면 프로세스가 죽는다
  upstream.on('error', () => {});
  // 핸드셰이크 답과 함께 온 글을 놓치지 않게 먼저 듣는다. 페이지 쪽은 글을 받으면 열린다
  upstream.on('message', (data, isBinary) => toPage(isBinary ? toBuffer(data) : toBuffer(data).toString('utf8')));
  // 페이지 쪽이 닫히면(이동, 탭 닫기 포함) 바깥 쪽도 닫는다. 잇는 중에 닫혀도 남지 않게 먼저 건다
  route.onClose((code, reason) => {
    try {
      if (sendableCode(code)) upstream.close(code, reason ?? '');
      else upstream.close();
    } catch {
      upstream.terminate();
    }
  });
  const opened = await new Promise<boolean>((resolve) => {
    upstream.once('open', () => resolve(true));
    upstream.once('close', () => resolve(false));
  });
  if (!opened) {
    upstream.terminate();
    report('aborted', 'failed');
    await route.close({ code: 1006, reason: '' }).catch(() => {});
    return;
  }

  upstream.on('close', (code, reason) => {
    void route.close({ ...(sendableCode(code) ? { code } : {}), reason: reason.toString('utf8').slice(0, 120) }).catch(() => {});
  });
  route.onMessage((message) => {
    if (!outgoing(message)) return;
    if (upstream.readyState === WebSocket.OPEN) upstream.send(message);
  });
  report('continued');
}

/**
 * Playwright의 흉내 웹소켓에서 직접 잇기(_apiConnect, _apiPassThrough)를 막는다.
 * 페이지 스크립트가 이 함수를 부르면 브라우저가 검사 없이 바로 잇기 때문이다.
 * 흉내 스크립트 다음에 넣어야 한다(문맥의 routeWebSocket 뒤에 addInitScript).
 */
export const SOCKET_HARDEN_JS = `(() => {
  try {
    const W = globalThis.WebSocket;
    const P = W && W.prototype && Object.getPrototypeOf(W.prototype);
    if (!P) return;
    const deny = function () { throw new Error('blocked'); };
    for (const name of ['_apiConnect', '_apiPassThrough']) {
      if (typeof P[name] === 'function') Object.defineProperty(P, name, { value: deny, writable: false, configurable: false });
    }
  } catch {}
})();`;
