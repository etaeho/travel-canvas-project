// 요청 검사 시험(06의 BT07 완료 확인 ⑥⑦, 04의 5-1절, 05의 BC7).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Space } from '../../src/browser/space';
import { makeHarness, type Harness } from './helpers';

const SHOP = 'https://shop.example.test';

/** 끊길 이동. 끊긴 뒤 브라우저가 오류 화면을 다 열 때까지 기다린다. 다음 이동이 끼어들지 않게 */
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

describe('내부망 막기(사람이 연 요청도)', () => {
  let h: Harness;
  let space: Space;
  beforeAll(async () => {
    h = makeHarness();
    space = await h.manager.openSpace({});
  });
  afterAll(async () => {
    await h.dispose();
  });

  const blockedGoto = async (url: string) => {
    const error = await gotoBlocked(space, url);
    expect(error, url).not.toBeNull();
    expect(h.requests.some((r) => r.url === url && r.outcome === 'aborted'), url).toBe(true);
  };

  it('IP 직접', async () => {
    await blockedGoto('http://10.0.0.1/');
    await blockedGoto('http://127.0.0.1:8080/');
  });

  it('localhost와 점 없는 이름', async () => {
    await blockedGoto('http://localhost/');
    await blockedGoto('http://router/');
  });

  it('이름이 내부망 IP로 풀림', async () => {
    await blockedGoto('https://internal.example.test/');
  });

  it('302로 내부망에 넘김', async () => {
    const error = await gotoBlocked(space, 'https://redirect.example.test/');
    expect(error).not.toBeNull();
    expect(h.requests.some((r) => r.url === 'https://redirect.example.test/' && r.outcome === 'aborted' && r.why === 'redirect-blocked')).toBe(true);
    expect(h.requests.some((r) => r.url.startsWith('http://127.0.0.1') && r.outcome !== 'aborted')).toBe(false);
  });

  it('페이지 속 내부망 그림 요청', async () => {
    await space.page.goto('https://img.example.test/');
    await space.page.waitForLoadState('load');
    expect(h.requests.some((r) => r.url === 'http://192.168.0.1/camera.jpg' && r.outcome === 'aborted')).toBe(true);
    expect(h.fulfilled('https://img.example.test/ok.png')).toBe(1);
  });

  it('대응표에 없는 주소는 끊는다(바깥으로 나가지 않는다)', async () => {
    await blockedGoto('https://shop.example.test/nothing-here');
  });

  it('웹소켓도 내부망이면 잇지 않는다', async () => {
    await space.page.goto(`${SHOP}/`);
    const closed = await space.page.evaluate(
      () =>
        new Promise<string>((resolve) => {
          const ws = new WebSocket('ws://127.0.0.1:9/');
          ws.onopen = () => resolve('open');
          ws.onclose = () => resolve('closed');
          ws.onerror = () => resolve('error');
        }),
    );
    expect(closed).not.toBe('open');
  });
});

describe('AI 동작 중 마지막 단계 주소', () => {
  let h: Harness;
  let space: Space;
  beforeAll(async () => {
    h = makeHarness();
    space = await h.manager.openSpace({});
  });
  afterAll(async () => {
    await h.dispose();
  });

  it('⑦ AI 동작 중 마지막 단계 문서 요청은 끊기고 finalStepHits에 남는다', async () => {
    await space.page.goto(`${SHOP}/auto-final`);
    space.beginAiAction();
    await space.page.click('#next');
    await space.endAiAction();
    expect(space.finalStepHits).toEqual([`${SHOP}/booking/confirm`]);
    expect(h.fulfilled(`${SHOP}/booking/confirm`)).toBe(0);
    expect(space.aiActing).toBe(false);
  });

  it('⑦ AI 동작이 아닐 때는 간다(사람이 누름)', async () => {
    space.finalStepHits = [];
    await space.page.goto(`${SHOP}/auto-final`);
    await Promise.all([space.page.waitForURL(`${SHOP}/booking/confirm`), space.page.click('#next')]);
    expect(h.fulfilled(`${SHOP}/booking/confirm`)).toBe(1);
    expect(space.finalStepHits).toEqual([]);
  });

  it('AI 동작 중 마지막 단계로 가는 POST(fetch)도 끊는다', async () => {
    await space.page.goto(`${SHOP}/`);
    space.beginAiAction();
    await space.page.evaluate(() => fetch('/post/submit', { method: 'POST', body: 'x' }).catch(() => null));
    await space.endAiAction();
    expect(space.finalStepHits).toEqual([`${SHOP}/post/submit`]);
  });

  it('AI 동작 중 탭 이동은 사이트 간격을 거친다. 사람이 연 이동은 세지 않는다', async () => {
    const before = h.manager.limiter.counts()['example.test']?.today ?? 0;
    await space.page.goto(`${SHOP}/`);
    expect(h.manager.limiter.counts()['example.test']?.today ?? 0).toBe(before);
    space.beginAiAction();
    await space.page.goto(`${SHOP}/my/bookings`);
    await space.endAiAction();
    expect(h.manager.limiter.counts()['example.test']?.today).toBe(before + 1);
  });

  it('쉬는 사이트로 가는 AI 이동은 끊고 limitHits에 남긴다', async () => {
    h.manager.limiter.markBlocked('captcha.example.test', 'captcha');
    space.beginAiAction();
    await space.page.goto(`${SHOP}/`).catch(() => null);
    await space.endAiAction();
    expect(space.limitHits).toEqual([{ url: `${SHOP}/`, reason: 'blocked' }]);
  });
});
