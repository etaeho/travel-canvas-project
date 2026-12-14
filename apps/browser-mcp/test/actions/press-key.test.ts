// 키 누르기 시험(06의 BT09 완료 확인 ②③, 05의 4-5절, BC6·BC9).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { navigate } from '../../src/actions/navigate';
import { pressKey } from '../../src/actions/press-key';
import type { Space } from '../../src/browser/space';
import { readPage } from '../../src/page/read';
import type { PageElement } from '../../src/types';
import { loginAsHuman, makeClockHarness, type ClockHarness } from './helpers';

const SHOP = 'https://shop.example.test';
let h: ClockHarness;
let space: Space;

beforeEach(async () => {
  h = makeClockHarness();
  space = await h.manager.openSpace({});
});
afterEach(async () => {
  await h.dispose();
});

async function refWhere(pred: (e: PageElement) => boolean): Promise<string> {
  const el = (await readPage(space)).elements.find(pred);
  if (!el) throw new Error('요소 없음');
  return el.ref;
}

describe('pressKey', () => {
  it('BC6 예약 폼 칸에서 Enter → needs_user, final-step, 요청 0', async () => {
    await loginAsHuman(space.page);
    const name = await refWhere((e) => e.field === 'text');
    const out = await pressKey(space, 'Enter', h.manager.limiter, name);
    expect(out).toMatchObject({ status: 'needs_user', reason: 'final-step' });
    expect(h.fulfilled(`${SHOP}/booking/confirm`)).toBe(0);
  });

  it('BC6 게시 폼 제목 칸에서 Enter → final-step', async () => {
    await navigate(space, 'https://board.example.test/write', h.manager.limiter);
    expect(await pressKey(space, 'Enter', h.manager.limiter, await refWhere((e) => e.field === 'text'))).toMatchObject({
      status: 'needs_user',
      reason: 'final-step',
    });
  });

  it('BC6 [예약 확정]에 초점을 두고 Space → final-step', async () => {
    await loginAsHuman(space.page);
    expect(await pressKey(space, 'Space', h.manager.limiter, await refWhere((e) => e.text === '예약 확정'))).toMatchObject({
      status: 'needs_user',
      reason: 'final-step',
    });
  });

  it('BC9 비밀번호 칸에서 Enter → needs_user, login-needed. 아이디 칸 Enter도 로그인 폼이라 보내지 않는다', async () => {
    await navigate(space, `${SHOP}/login`, h.manager.limiter);
    expect(await pressKey(space, 'Enter', h.manager.limiter, await refWhere((e) => e.field === 'secret'))).toMatchObject({
      status: 'needs_user',
      reason: 'login-needed',
    });
    expect(await pressKey(space, 'Enter', h.manager.limiter, await refWhere((e) => e.field === 'text'))).toMatchObject({
      status: 'needs_user',
      reason: 'login-needed',
    });
    expect(h.requests.filter((r) => r.method === 'POST')).toEqual([]);
  });

  it('비밀 칸에 Space·Backspace는 쓰는 것이라 거부한다', async () => {
    await navigate(space, `${SHOP}/login`, h.manager.limiter);
    await space.page.fill('input[name=password]', 'PW-7f3a9c');
    const ref = await refWhere((e) => e.field === 'secret');
    expect(await pressKey(space, 'Backspace', h.manager.limiter, ref)).toMatchObject({ status: 'refused', reason: 'secret-field' });
    expect(await pressKey(space, 'Space', h.manager.limiter, ref)).toMatchObject({ status: 'refused', reason: 'secret-field' });
    expect(await space.page.inputValue('input[name=password]')).toBe('PW-7f3a9c');
  });

  it('받지 않는 키 → refused, key-not-allowed', async () => {
    for (const key of ['F5', 'Control+a', 'a', 'Meta']) {
      const out = await pressKey(space, key, h.manager.limiter);
      expect(out, key).toMatchObject({ status: 'refused', reason: 'key-not-allowed' });
      expect(out.say).toContain('Enter');
    }
  });

  it('Tab과 보통 검색 폼 Enter는 누른다', async () => {
    await space.page.setContent('<form action="https://shop.example.test/my/bookings"><input name="q"><button>찾기</button></form>');
    const q = await refWhere((e) => e.kind === 'input');
    expect((await pressKey(space, 'Tab', h.manager.limiter, q)).status).toBe('ok');
    const out = await pressKey(space, 'Enter', h.manager.limiter, q);
    expect(out).toMatchObject({ status: 'ok', data: { changed: true } });
    expect(out.url).toBe(`${SHOP}/my/bookings?q=`);
  });
});
