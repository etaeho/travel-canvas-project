// 브라우저 관리자 시험(06의 BT07 완료 확인 ①~⑤, 05의 BC2·BC3·BC11).
import { rmSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ToolError } from '../../src/types';
import { SESSION_COOKIE } from '../sites/index';
import { makeHarness, tempDir, type Harness } from './helpers';

const SHOP = 'https://shop.example.test';

/** 시험 코드가 사람처럼 로그인한다 */
async function loginAsHuman(page: import('playwright').Page): Promise<void> {
  await page.goto(`${SHOP}/login`);
  await page.fill('input[name=username]', 'tester');
  await page.fill('input[name=password]', 'PW-7f3a9c');
  await page.click('button[type=submit]');
  await page.waitForLoadState('load');
}

describe('공간 셋과 로그인 공유', () => {
  let h: Harness;
  beforeAll(() => {
    h = makeHarness({ maxSpaces: 3 });
  });
  afterAll(async () => {
    await h.dispose();
  });

  it('① 공간마다 새 창이다(창 번호가 다르다)', async () => {
    const a = await h.manager.openSpace({ name: '가' });
    const b = await h.manager.openSpace({ name: '나' });
    const windowOf = async (page: import('playwright').Page) => {
      const cdp = await page.context().newCDPSession(page);
      const { windowId } = (await cdp.send('Browser.getWindowForTarget')) as { windowId: number };
      await cdp.detach();
      return windowId;
    };
    expect(await windowOf(a.page)).not.toBe(await windowOf(b.page));
  });

  it('② 공간 셋이 각자 다른 페이지를 보인다', async () => {
    const c = await h.manager.openSpace({ name: '다' });
    const [a, b] = [h.manager.getSpace('s1')!, h.manager.getSpace('s2')!];
    await a.page.goto(`${SHOP}/`);
    await b.page.goto('https://board.example.test/write');
    await c.page.goto('https://hidden.example.test/');
    expect([a.currentUrl(), b.currentUrl(), c.currentUrl()]).toEqual([
      `${SHOP}/`,
      'https://board.example.test/write',
      'https://hidden.example.test/',
    ]);
    expect(new Set([a.page, b.page, c.page]).size).toBe(3);
    expect(h.manager.listSpaces().map((s) => s.id)).toEqual(['s1', 's2', 's3']);
  });

  it('② 한 공간에서 가짜 로그인을 하면 다른 공간에서도 로그인돼 있다', async () => {
    const [a, b] = [h.manager.getSpace('s1')!, h.manager.getSpace('s2')!];
    await loginAsHuman(a.page);
    expect(await a.page.textContent('h1')).toBe('체험 예약');
    await b.page.goto(`${SHOP}/reserve`);
    expect(await b.page.textContent('h1')).toBe('체험 예약');
  });

  it('상한을 넘는 openSpace는 space-limit', async () => {
    await expect(h.manager.openSpace({})).rejects.toMatchObject({ reason: 'space-limit' });
  });

  it('창 제목 앞에 공간 이름이 붙고, 결과 제목에서는 뗀다', async () => {
    const a = h.manager.getSpace('s1')!;
    await a.applyTitle();
    expect(await a.page.title()).toBe('[가] 가짜 가게 예약');
    expect(await a.title()).toBe('가짜 가게 예약');
  });
});

describe('로그인 유지와 프로필 잠금', () => {
  it('③ 같은 프로필로 다시 띄우면 쿠키가 남아 있다', async () => {
    const dir = tempDir();
    try {
      const first = makeHarness({ dir });
      const s = await first.manager.openSpace({});
      await loginAsHuman(s.page);
      await first.dispose();

      const second = makeHarness({ dir });
      const again = await second.manager.openSpace({});
      const cookies = await again.page.context().cookies(SHOP);
      expect(cookies.map((c) => `${c.name}=${c.value}`)).toContain(SESSION_COOKIE);
      await again.page.goto(`${SHOP}/reserve`);
      expect(await again.page.textContent('h1')).toBe('체험 예약');
      await second.dispose();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('④ 같은 프로필을 둘째 관리자가 쓰면 profile-in-use', async () => {
    const dir = tempDir();
    const first = makeHarness({ dir });
    const second = makeHarness({ dir });
    try {
      await first.manager.openSpace({});
      const error = await second.manager.openSpace({}).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ToolError);
      expect((error as ToolError).reason).toBe('profile-in-use');
    } finally {
      await second.dispose();
      await first.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('창 닫힘', () => {
  let h: Harness;
  beforeAll(() => {
    h = makeHarness();
  });
  afterAll(async () => {
    await h.dispose();
  });

  it('⑤ 페이지를 닫으면 그 공간만 closed-by-user', async () => {
    const a = await h.manager.openSpace({});
    const b = await h.manager.openSpace({});
    await b.page.close();
    await expect.poll(() => b.state).toBe('closed-by-user');
    expect(a.state).toBe('open');
    // 목록에 한 번 보이고 지운다
    expect(h.manager.listSpaces().find((s) => s.id === b.id)?.state).toBe('closed-by-user');
    expect(h.manager.listSpaces().find((s) => s.id === b.id)).toBeUndefined();
    await a.page.goto(`${SHOP}/`);
    expect(a.currentUrl()).toBe(`${SHOP}/`);
  });

  it('⑤ 문맥을 닫으면 모두 닫히고 다음 openSpace가 다시 띄운다', async () => {
    const before = h.manager.listSpaces().filter((s) => s.state === 'open');
    expect(before.length).toBe(1);
    const space = h.manager.getSpace(before[0]!.id)!;
    await space.page.context().close();
    await expect.poll(() => space.state).toBe('closed-by-user');
    const next = await h.manager.openSpace({});
    expect(next.state).toBe('open');
    await next.page.goto(`${SHOP}/`);
    expect(await next.page.textContent('h1')).toBe('가짜 가게');
  });

  it('closeSpace는 closed, 열린 공간이 0이면 브라우저를 닫고 잠금은 둔다', async () => {
    const open = h.manager.listSpaces().filter((s) => s.state === 'open');
    for (const s of open) expect(await h.manager.closeSpace(s.id)).toBe(true);
    expect(h.manager.context()).toBeNull();
    expect(h.manager.lockHeld()).toBe(true);
    expect(await h.manager.closeSpace('s99')).toBe(false);
  });

  it('cleanup은 오래 안 쓴 공간을 닫는다', async () => {
    let now = 1_000_000;
    const c = makeHarness({ deps: { now: () => now } });
    try {
      const a = await c.manager.openSpace({});
      now += 10 * 60_000;
      const b = await c.manager.openSpace({});
      now += 25 * 60_000;
      expect(await c.manager.cleanup({ idleMinutes: 30 })).toEqual([a.id]);
      expect(b.state).toBe('open');
      expect(await c.manager.cleanup({ all: true })).toEqual([b.id]);
    } finally {
      await c.dispose();
    }
  });
});
