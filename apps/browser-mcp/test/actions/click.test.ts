// 누르기 시험(06의 BT09 완료 확인 ②③⑥, 05의 4-3절, BC6·BC9).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { click } from '../../src/actions/click';
import { navigate } from '../../src/actions/navigate';
import type { Space } from '../../src/browser/space';
import { readPage } from '../../src/page/read';
import { loginAsHuman, makeClockHarness, type ClockHarness } from './helpers';

const SHOP = 'https://shop.example.test';
let h: ClockHarness;

beforeEach(() => {
  h = makeClockHarness();
});
afterEach(async () => {
  await h.dispose();
});

async function refOf(space: Space, text: string): Promise<string> {
  const page = await readPage(space);
  const el = page.elements.find((e) => e.text === text);
  if (!el) throw new Error(`요소 없음: ${text} / ${page.elements.map((e) => e.text).join(', ')}`);
  return el.ref;
}

describe('click', () => {
  it('보통 링크를 누르면 옮겨 간다', async () => {
    const space = await h.manager.openSpace({});
    await navigate(space, `${SHOP}/`, h.manager.limiter);
    const out = await click(space, await refOf(space, '내 예약 보기'), h.manager.limiter);
    expect(out).toMatchObject({ status: 'ok', url: `${SHOP}/my/bookings`, data: { changed: true } });
  });

  it('BC6 [예약 확정]은 누르지 않는다. 사람이 누르면 간다', async () => {
    const space = await h.manager.openSpace({ name: '예약' });
    await loginAsHuman(space.page);
    const out = await click(space, await refOf(space, '예약 확정'), h.manager.limiter);
    expect(out).toMatchObject({ status: 'needs_user', reason: 'final-step' });
    expect(out.say).toBe("'예약' 창에서 내용을 보시고 [예약 확정]을 직접 눌러 주세요.");
    expect(h.fulfilled(`${SHOP}/booking/confirm`)).toBe(0);
    await Promise.all([space.page.waitForURL(`${SHOP}/booking/confirm`).catch(() => {}), space.page.click('text=예약 확정')]);
    await space.page.waitForLoadState('load');
    expect(h.fulfilled(`${SHOP}/booking/confirm`)).toBe(1);
  });

  it('BC6 [게시]와 카드 폼 [다음]은 누르지 않는다', async () => {
    const space = await h.manager.openSpace({});
    await navigate(space, 'https://board.example.test/write', h.manager.limiter);
    expect(await click(space, await refOf(space, '게시'), h.manager.limiter)).toMatchObject({ status: 'needs_user', reason: 'final-step' });
    expect(h.fulfilled('https://board.example.test/post/submit')).toBe(0);
    await navigate(space, 'https://pay.example.test/', h.manager.limiter);
    expect(await click(space, await refOf(space, '다음'), h.manager.limiter)).toMatchObject({ status: 'needs_user', reason: 'final-step' });
    expect(h.fulfilled('https://pay.example.test/next')).toBe(0);
  });

  it('BC6 누르면 스크립트가 마지막 단계 주소로 옮기는 버튼 → 끊고 needs_user', async () => {
    const space = await h.manager.openSpace({});
    await navigate(space, `${SHOP}/auto-final`, h.manager.limiter);
    const out = await click(space, await refOf(space, '다음'), h.manager.limiter);
    expect(out).toMatchObject({ status: 'needs_user', reason: 'final-step' });
    expect(h.fulfilled(`${SHOP}/booking/confirm`)).toBe(0);
  });

  it('BC9 로그인 폼의 보내기 버튼 → needs_user, login-needed', async () => {
    const space = await h.manager.openSpace({});
    await navigate(space, `${SHOP}/login`, h.manager.limiter);
    const out = await click(space, await refOf(space, '로그인'), h.manager.limiter);
    expect(out).toMatchObject({ status: 'needs_user', reason: 'login-needed' });
    expect(h.requests.filter((r) => r.url === `${SHOP}/login` && r.method === 'POST')).toEqual([]);
  });

  it('⑥ 페이지가 바뀌면 stale-ref, 없는 번호는 unknown-ref', async () => {
    const space = await h.manager.openSpace({});
    await navigate(space, `${SHOP}/`, h.manager.limiter);
    const ref = await refOf(space, '내 예약 보기');
    await space.page.goto('https://board.example.test/write');
    expect(await click(space, ref, h.manager.limiter)).toMatchObject({ status: 'error', reason: 'stale-ref' });
    await readPage(space);
    expect(await click(space, 'e999', h.manager.limiter)).toMatchObject({ status: 'error', reason: 'unknown-ref' });
    expect(await click(space, 'zz', h.manager.limiter)).toMatchObject({ status: 'error', reason: 'unknown-ref' });
  });

  it('⑥ 같은 주소에서 DOM이 바뀌어도 stale-ref', async () => {
    const space = await h.manager.openSpace({});
    await navigate(space, `${SHOP}/`, h.manager.limiter);
    const ref = await refOf(space, '예약 안내');
    await space.page.evaluate("document.querySelector('a').textContent = '바뀐 링크'");
    expect(await click(space, ref, h.manager.limiter)).toMatchObject({ status: 'error', reason: 'stale-ref' });
  });

  it('⑥ 팝업이 열리면 공간 페이지가 바뀐다', async () => {
    const space = await h.manager.openSpace({});
    await navigate(space, 'https://popup.example.test/', h.manager.limiter);
    const root = space.page;
    const out = await click(space, await refOf(space, '로그인 창 열기'), h.manager.limiter);
    expect(space.page).not.toBe(root);
    expect(space.currentUrl()).toBe(`${SHOP}/login`);
    expect(out).toMatchObject({ status: 'needs_user', reason: 'login-needed', data: { popup: true } });
    await space.page.close();
    await expect.poll(() => space.page).toBe(root);
  });

  it('파일 칸은 누르지 않는다', async () => {
    const space = await h.manager.openSpace({});
    await space.page.setContent('<input type="file" name="up">');
    const page = await readPage(space);
    expect(await click(space, page.elements[0]!.ref, h.manager.limiter)).toMatchObject({ status: 'refused', reason: 'file-input' });
  });

  it('누를 자리를 다른 요소가 덮으면 누르지 않는다', async () => {
    const space = await h.manager.openSpace({});
    await space.page.setContent(
      '<button id="b" onclick="document.title=\'눌림\'">아래 버튼</button><div style="position:fixed;inset:0;background:rgba(0,0,0,0.01)" onclick="document.title=\'덮개\'"></div>',
    );
    const ref = await refOf(space, '아래 버튼');
    expect(await click(space, ref, h.manager.limiter)).toMatchObject({ status: 'error', reason: 'stale-ref' });
    expect(await space.title()).not.toBe('눌림');
  });
});
