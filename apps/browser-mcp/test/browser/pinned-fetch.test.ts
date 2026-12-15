// 검사한 IP로만 잇는 가져오기 시험(검수 지적 3).
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPinnedFetch } from '../../src/browser/pinned-fetch';

let server: Server;
let port = 0;
let lastHost = '';

beforeAll(async () => {
  server = createServer((req, res) => {
    lastHost = req.headers.host ?? '';
    if (req.url === '/gz') {
      res.writeHead(200, { 'content-type': 'text/plain', 'content-encoding': 'gzip' });
      res.end(gzipSync('풀린 본문'));
      return;
    }
    res.writeHead(200, { 'content-type': 'text/plain', 'set-cookie': ['a=1; Path=/', 'b=2; Path=/'] });
    res.end(`${req.method} ${req.url}`);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});
afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const req = (path: string) => ({ url: `http://not-resolvable.invalid:${port}${path}`, method: 'GET', headers: { accept: '*/*' }, body: null, address: '127.0.0.1' });

describe('createPinnedFetch', () => {
  it('이름을 풀지 않고 받은 IP로 잇는다. Host 머리글은 원래 이름이다', async () => {
    const fetch = createPinnedFetch({ timeoutMs: 5000, isPrivate: () => false });
    const out = await fetch(req('/x'));
    expect(out.status).toBe(200);
    expect(out.body.toString()).toBe('GET /x');
    expect(lastHost).toBe(`not-resolvable.invalid:${port}`);
    expect(out.headers.filter(([k]) => k.toLowerCase() === 'set-cookie').map(([, v]) => v)).toEqual(['a=1; Path=/', 'b=2; Path=/']);
  });

  it('압축한 본문을 푼다', async () => {
    const fetch = createPinnedFetch({ timeoutMs: 5000, isPrivate: () => false });
    expect((await fetch(req('/gz'))).body.toString()).toBe('풀린 본문');
  });

  it('이은 상대 주소가 내부망이면 끊는다', async () => {
    const fetch = createPinnedFetch({ timeoutMs: 5000, isPrivate: (ip) => ip === '127.0.0.1' });
    await expect(fetch(req('/x'))).rejects.toThrow();
  });

  it('검사한 IP가 없으면 잇지 않는다', async () => {
    const fetch = createPinnedFetch({ timeoutMs: 5000, isPrivate: () => false });
    await expect(fetch({ ...req('/x'), address: '' })).rejects.toThrow();
  });
});
