// 검사한 IP로만 잇는 가져오기(검수 지적 3, 이름 풀이 바꿔치기 막기).
//
// 요청 검사는 이름을 풀어 내부망이 아닌지 본다. 그 뒤 가져오기가 이름을 다시 풀면
// 그사이 답이 내부망 IP로 바뀔 수 있다(DNS rebinding). 그래서 이름을 다시 풀지 않고
// 검사를 마친 IP로 바로 잇는다. 인증서는 원래 이름으로 확인한다(SNI도 원래 이름).
// 이은 뒤에도 상대 주소가 그 IP인지 한 번 더 본다.
import http from 'node:http';
import https from 'node:https';
import { isIPv6 } from 'node:net';
import type { Socket } from 'node:net';
import zlib from 'node:zlib';
import type { UpstreamFetch, UpstreamRequest, UpstreamResponse } from '../deps';

/** 응답 본문 상한. 넘으면 끊는다 */
export const MAX_BODY_BYTES = 100 * 1024 * 1024;

/** 그대로 보내지 않는 요청 머리글. 연결마다 다시 정하거나 Node가 정한다 */
const DROP_REQUEST_HEADERS = new Set(['host', 'connection', 'keep-alive', 'proxy-connection', 'transfer-encoding', 'upgrade', 'te', 'accept-encoding', 'content-length']);

/** 같은 이름으로 다시 이을 때 연결을 나눠 쓴다. 나눠 쓰는 연결도 검사한 IP로 이은 것이다 */
const httpAgent = new http.Agent({ keepAlive: true });
const httpsAgent = new https.Agent({ keepAlive: true });

function decode(body: Buffer, encoding: string | undefined): Buffer {
  switch ((encoding ?? '').trim().toLowerCase()) {
    case 'gzip':
    case 'x-gzip':
      return zlib.gunzipSync(body);
    case 'deflate':
      try {
        return zlib.inflateSync(body);
      } catch {
        return zlib.inflateRawSync(body);
      }
    case 'br':
      return zlib.brotliDecompressSync(body);
    default:
      return body;
  }
}

export interface PinnedFetchOptions {
  timeoutMs: number;
  /** 이은 상대 주소를 다시 볼 때 쓴다. 내부망이면 참 */
  isPrivate(ip: string): boolean;
}

export function createPinnedFetch(options: PinnedFetchOptions): UpstreamFetch {
  return (request) => pinnedFetch(request, options);
}

function pinnedFetch(request: UpstreamRequest, options: PinnedFetchOptions): Promise<UpstreamResponse> {
  const url = new URL(request.url);
  const secure = url.protocol === 'https:';
  const address = request.address;
  if (!address) return Promise.reject(new Error('검사한 IP가 없습니다'));
  const family = isIPv6(address) ? 6 : 4;
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(request.headers)) {
    const key = name.toLowerCase();
    if (key.startsWith(':') || DROP_REQUEST_HEADERS.has(key)) continue;
    headers[key] = value;
  }
  headers['accept-encoding'] = 'gzip, deflate, br';
  if (request.body && request.body.length > 0) headers['content-length'] = String(request.body.length);

  // 이름을 다시 풀지 않는다. 검사를 마친 IP를 준다
  const lookup = (_host: string, opts: { all?: boolean }, cb: (...args: unknown[]) => void) => {
    if (opts.all) cb(null, [{ address, family }]);
    else cb(null, address, family);
  };

  return new Promise<UpstreamResponse>((resolve, reject) => {
    const req = (secure ? https : http).request(
      url,
      {
        method: request.method,
        headers,
        agent: secure ? httpsAgent : httpAgent,
        lookup: lookup as never,
        timeout: options.timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_BODY_BYTES) {
            req.destroy(new Error('응답이 너무 큽니다'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('error', reject);
        res.on('end', () => {
          try {
            const raw = Buffer.concat(chunks);
            const body = request.method.toUpperCase() === 'HEAD' ? raw : decode(raw, res.headers['content-encoding'] as string | undefined);
            const out: [string, string][] = [];
            for (let i = 0; i + 1 < res.rawHeaders.length; i += 2) out.push([res.rawHeaders[i] as string, res.rawHeaders[i + 1] as string]);
            resolve({ status: res.statusCode ?? 502, headers: out, body });
          } catch (error) {
            reject(error);
          }
        });
      },
    );
    // 새로 이은 연결의 상대 주소를 다시 본다
    // 나눠 쓰는 연결은 만들 때 이미 검사한 IP로 이은 것이라 내부망인지만 본다
    req.on('socket', (socket: Socket) => {
      const remoteOf = () => socket.remoteAddress?.replace(/^::ffff:/, '') ?? '';
      if (socket.remoteAddress) {
        if (options.isPrivate(remoteOf())) req.destroy(new Error('내부망 주소로 이어졌습니다'));
        return;
      }
      socket.once('connect', () => {
        const remote = remoteOf();
        if (remote !== address.replace(/^::ffff:/, '') || options.isPrivate(remote)) req.destroy(new Error('검사하지 않은 주소로 이어졌습니다'));
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    if (request.body && request.body.length > 0) req.write(request.body);
    req.end();
  });
}
