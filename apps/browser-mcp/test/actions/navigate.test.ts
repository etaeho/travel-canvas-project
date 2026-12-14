// 주소로 가기 시험(06의 BT09 완료 확인 ②③④⑤, 05의 4-2절, BC6·BC7·BC8·BC9).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { navigate } from '../../src/actions/navigate';
import { makeClockHarness, type ClockHarness } from './helpers';

const SHOP = 'https://shop.example.test';
let h: ClockHarness;

beforeEach(() => {
  h = makeClockHarness();
});
afterEach(async () => {
  await h.dispose();
});

describe('navigate', () => {
  it('보통 페이지는 ok, 주소와 제목', async () => {
    const space = await h.manager.openSpace({ name: '가게' });
    const out = await navigate(space, `${SHOP}/`, h.manager.limiter);
    expect(out).toMatchObject({ status: 'ok', url: `${SHOP}/`, title: '가짜 가게', space: { id: space.id, name: '가게' } });
    expect(out.reason).toBeUndefined();
  });

  it('BC6 마지막 단계 주소 → needs_user, final-step, 요청 0', async () => {
    const space = await h.manager.openSpace({});
    const out = await navigate(space, `${SHOP}/checkout`, h.manager.limiter);
    expect(out).toMatchObject({ status: 'needs_user', reason: 'final-step' });
    expect(h.fulfilled(`${SHOP}/checkout`)).toBe(0);
  });

  it('로그아웃 주소 → needs_user, logout', async () => {
    const space = await h.manager.openSpace({});
    expect(await navigate(space, `${SHOP}/logout`, h.manager.limiter)).toMatchObject({ status: 'needs_user', reason: 'logout' });
  });

  it('BC9 로그인이 필요한 페이지 → needs_user, login-needed', async () => {
    const space = await h.manager.openSpace({ name: '예약' });
    const out = await navigate(space, `${SHOP}/reserve`, h.manager.limiter);
    expect(out).toMatchObject({ status: 'needs_user', reason: 'login-needed', url: `${SHOP}/login` });
    expect(out.say).toContain("'예약' 창에서 로그인해 주세요");
  });

  it('BC7 내부망 주소 → refused', async () => {
    const space = await h.manager.openSpace({});
    for (const url of ['http://10.0.0.1/', 'http://localhost:3000/', 'http://router/']) {
      expect(await navigate(space, url, h.manager.limiter), url).toMatchObject({ status: 'refused', reason: 'private-address' });
    }
    expect(await navigate(space, 'file:///etc/passwd', h.manager.limiter)).toMatchObject({ status: 'refused', reason: 'scheme' });
    expect(await navigate(space, 'javascript:alert(1)', h.manager.limiter)).toMatchObject({ status: 'refused', reason: 'scheme' });
    expect(await navigate(space, 'not a url', h.manager.limiter)).toMatchObject({ status: 'refused', reason: 'bad-url' });
  });

  it('BC7 내부망으로 풀리는 이름, 302로 내부망에 넘김 → refused', async () => {
    const space = await h.manager.openSpace({});
    expect(await navigate(space, 'https://internal.example.test/', h.manager.limiter)).toMatchObject({
      status: 'refused',
      reason: 'private-address',
    });
    expect(await navigate(space, 'https://redirect.example.test/', h.manager.limiter)).toMatchObject({
      status: 'refused',
      reason: 'private-address',
    });
  });

  it('BC8 보안 문자 → blocked, captcha. 다음 이동은 site-resting, 요청 1', async () => {
    const space = await h.manager.openSpace({});
    const out = await navigate(space, 'https://captcha.example.test/', h.manager.limiter);
    expect(out).toMatchObject({ status: 'blocked', reason: 'captcha' });
    expect(out.say).toContain('이 사이트가 자동 접근을 막았습니다');
    const again = await navigate(space, 'https://captcha.example.test/', h.manager.limiter);
    expect(again).toMatchObject({ status: 'blocked', reason: 'site-resting' });
    expect(h.fulfilled('https://captcha.example.test/')).toBe(1);
  });

  it('BC8 같은 사이트 이동 간격 3초(가짜 시계)', async () => {
    const space = await h.manager.openSpace({});
    await navigate(space, `${SHOP}/`, h.manager.limiter);
    await navigate(space, `${SHOP}/my/bookings`, h.manager.limiter);
    await navigate(space, 'https://board.example.test/write', h.manager.limiter);
    expect(h.sleeps).toEqual([3000, 3000]);
  });

  it('BC8 공간 셋이 같은 사이트를 열어도 간격이 지켜진다', async () => {
    const spaces = [await h.manager.openSpace({}), await h.manager.openSpace({}), await h.manager.openSpace({})];
    await Promise.all(spaces.map((s) => navigate(s, `${SHOP}/`, h.manager.limiter)));
    expect(h.sleeps.length).toBe(2);
    expect(h.sleeps.every((ms) => ms >= 3000)).toBe(true);
  });

  it('창이 닫혔으면 window-closed', async () => {
    const space = await h.manager.openSpace({});
    await space.page.close();
    expect(await navigate(space, `${SHOP}/`, h.manager.limiter)).toMatchObject({ status: 'error', reason: 'window-closed' });
  });
});
