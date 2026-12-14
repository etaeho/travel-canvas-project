import { describe, expect, it } from 'vitest';
import { MAX_REDIRECTS, fetchFollowingRedirects, type FetchedResponse } from '../src/live-fetch';

/** 가짜 응답. 바깥 접속은 없다 */
function res(status: number, location: string | null = null): FetchedResponse<string> & { disposed: boolean } {
  const r = {
    status,
    location,
    raw: `${status}`,
    disposed: false,
    dispose: async () => {
      r.disposed = true;
    },
  };
  return r;
}

describe('fetchFollowingRedirects', () => {
  it('넘기기가 없으면 첫 응답을 준다', async () => {
    const out = await fetchFollowingRedirects('https://a.example.test/', {
      nonGet: false,
      first: async () => res(200),
      next: async () => {
        throw new Error('부르면 안 된다');
      },
      allow: async () => true,
    });
    expect(out).toEqual({ kind: 'response', finalUrl: 'https://a.example.test/', response: '200' });
  });

  it('넘긴 곳마다 allow를 부르고 상대 주소를 풀어 따라간다', async () => {
    const asked: [string, string][] = [];
    const queue = [res(302, 'https://b.example.test/z'), res(200)];
    const out = await fetchFollowingRedirects('https://a.example.test/x', {
      nonGet: false,
      first: async () => res(301, '/y'),
      next: async () => queue.shift()!,
      allow: async (url, from) => {
        asked.push([url, from]);
        return true;
      },
    });
    expect(asked).toEqual([
      ['https://a.example.test/y', 'https://a.example.test/x'],
      ['https://b.example.test/z', 'https://a.example.test/y'],
    ]);
    expect(out).toEqual({ kind: 'response', finalUrl: 'https://b.example.test/z', response: '200' });
  });

  it('allow가 거짓이면 blocked와 그 주소. 그 곳은 가져오지 않는다', async () => {
    const fetched: string[] = [];
    const out = await fetchFollowingRedirects('https://redirect.example.test/', {
      nonGet: false,
      first: async () => res(302, 'http://127.0.0.1/'),
      next: async (url) => {
        fetched.push(url);
        return res(200);
      },
      allow: async () => false,
    });
    expect(out).toEqual({ kind: 'blocked', blockedUrl: 'http://127.0.0.1/' });
    expect(fetched).toEqual([]);
  });

  it(`넘기기가 다섯 번(${MAX_REDIRECTS})을 넘으면 too-many-redirects`, async () => {
    expect(MAX_REDIRECTS).toBe(5);
    let nexts = 0;
    const out = await fetchFollowingRedirects('https://loop.example.test/', {
      nonGet: false,
      first: async () => res(302, '/loop'),
      next: async () => {
        nexts += 1;
        return res(302, '/loop');
      },
      allow: async () => true,
    });
    expect(out).toEqual({ kind: 'failed', reason: 'too-many-redirects' });
    expect(nexts).toBe(5);
  });

  it('다섯 번까지는 따라간다', async () => {
    let nexts = 0;
    const out = await fetchFollowingRedirects('https://loop.example.test/', {
      nonGet: false,
      first: async () => res(302, '/1'),
      next: async () => {
        nexts += 1;
        return nexts < 5 ? res(302, `/${nexts + 1}`) : res(200);
      },
      allow: async () => true,
    });
    expect(out.kind).toBe('response');
  });

  it('GET이 아닌 요청의 307·308은 따라가지 않는다', async () => {
    const out = await fetchFollowingRedirects('https://a.example.test/post', {
      nonGet: true,
      first: async () => res(307, '/other'),
      next: async () => res(200),
      allow: async () => true,
    });
    expect(out).toEqual({ kind: 'failed', reason: 'method-redirect' });
  });

  it('넘긴 응답은 버린다(dispose)', async () => {
    const first = res(302, '/y');
    await fetchFollowingRedirects('https://a.example.test/x', {
      nonGet: false,
      first: async () => first,
      next: async () => res(200),
      allow: async () => true,
    });
    expect(first.disposed).toBe(true);
  });
});
