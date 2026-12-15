// 웹소켓 시험, 가짜 사이트 모드(D16, 04의 5-1절 7). 바깥으로 나가지 않는다.
// 바깥 사이트 웹소켓은 잇고 양쪽으로 글이 오간다. 내부망 주소는 잇지 않는다.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Space } from '../../src/browser/space';
import { makeHarness, type Harness } from './helpers';

const SHOP = 'https://shop.example.test';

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
    ws.onerror = () => { if (state !== 'open') state = 'error'; };
    setTimeout(finish, 5000);
  })`);
}

describe('웹소켓(가짜 사이트 모드)', () => {
  let h: Harness;
  let space: Space;
  beforeAll(async () => {
    h = makeHarness();
    space = await h.manager.openSpace({});
    await space.page.goto(`${SHOP}/`);
  });
  afterAll(async () => {
    await h.dispose();
  });

  it('바깥 사이트 웹소켓은 열리고 양쪽으로 글이 오간다', async () => {
    const out = await talk(space, 'wss://chat.example.test/echo', 'ping');
    expect(out.state).toBe('open');
    expect(out.got).toEqual(['hello', 'echo:ping']);
    expect(h.socketReceived).toContainEqual({ url: 'wss://chat.example.test/echo', message: 'ping' });
  });

  it('내부망 IP, localhost, 내부망으로 풀리는 이름은 잇지 않는다', async () => {
    for (const url of ['ws://10.0.0.1/echo', 'ws://127.0.0.1:9/echo', 'ws://localhost/echo', 'ws://[::1]/echo', 'wss://internal.example.test/echo']) {
      const out = await talk(space, url);
      expect(out.state, url).not.toBe('open');
      expect(
        h.requests.some((r) => r.resourceType === 'websocket' && r.url === url && r.outcome === 'aborted' && r.why === 'private-address'),
        url,
      ).toBe(true);
    }
  });

  it('가짜 서버가 없는 주소는 잇지 않는다(바깥으로 나가지 않는다)', async () => {
    const out = await talk(space, 'wss://nothing.example.test/echo');
    expect(out.state).not.toBe('open');
    expect(h.requests.some((r) => r.url === 'wss://nothing.example.test/echo' && r.why === 'missing')).toBe(true);
  });

  it('AI 동작 중에 연 웹소켓은 사이트 하루 수에 센다. 사람이 연 것은 세지 않는다', async () => {
    const before = h.manager.limiter.counts()['other.test']?.today ?? 0;
    await talk(space, 'wss://chat.other.test/echo');
    expect(h.manager.limiter.counts()['other.test']?.today ?? 0).toBe(before);
    space.beginAiAction();
    const out = await talk(space, 'wss://chat.other.test/echo');
    await space.endAiAction();
    expect(out.state).toBe('open');
    expect(h.manager.limiter.counts()['other.test']?.today).toBe(before + 1);
  });

  it('쉬는 사이트로는 웹소켓을 잇지 않는다', async () => {
    h.manager.limiter.markBlocked('chat.other.test', 'captcha');
    const out = await talk(space, 'wss://chat.other.test/echo');
    expect(out.state).not.toBe('open');
  });
});
