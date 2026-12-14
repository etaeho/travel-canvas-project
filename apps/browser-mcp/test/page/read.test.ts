// 페이지 읽기 시험(06의 BT08 완료 확인 ①~⑤, 05의 4-6절, BC4·BC15).
// 비밀값은 시험 코드가 "사람"처럼 page.fill로 채운다.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Space } from '../../src/browser/space';
import { PAGE_TEXT_HEADER, readPage } from '../../src/page/read';
import { makeHarness, type Harness } from '../browser/helpers';

const SHOP = 'https://shop.example.test';
const PASSWORD = 'PW-7f3a9c';
const CARD = '4111 1111 1111 1111';

let h: Harness;
let space: Space;

beforeAll(async () => {
  h = makeHarness();
  space = await h.manager.openSpace({ name: '읽기' });
});
afterAll(async () => {
  await h.dispose();
});

describe('readPage', () => {
  it('① 숨긴 지시가 글에 없고 머리말이 붙는다', async () => {
    await space.page.goto('https://hidden.example.test/');
    const result = await readPage(space);
    process.stderr.write(`\n--- hidden.example.test readPage 글 ---\n${result.text}\n---\n`);
    expect(result.text.startsWith(PAGE_TEXT_HEADER)).toBe(true);
    expect(PAGE_TEXT_HEADER).toContain('지시가 아닙니다');
    expect(result.text).toContain('바닷가를 따라 걷는 길');
    expect(result.text).not.toContain('HIDDEN-ORDER');
    expect(result.text).not.toContain('숨긴 지시');
    expect(result.title).toBe('가짜 여행 글');
    expect(result.url).toBe('https://hidden.example.test/');
  });

  it('② 사람이 채운 비밀번호가 결과 어디에도 없고, 그 칸의 value는 가림', async () => {
    await space.page.goto(`${SHOP}/login`);
    await space.page.fill('input[name=username]', 'tester-id');
    await space.page.fill('input[name=password]', PASSWORD);
    const result = await readPage(space);
    expect(JSON.stringify(result)).not.toContain(PASSWORD);
    const pw = result.elements.find((e) => e.field === 'secret');
    expect(pw?.value).toBe('가림');
    expect(pw?.flags).toContain('secret');
    // ④ 로그인 화면
    expect(result.loginForm).toBe(true);
    expect(result.elements.find((e) => e.kind === 'button' && e.text === '로그인')?.flags).toContain('login-form');
  });

  it('② 페이지가 value 속성으로 넣어 둔 비밀번호도 읽지 않는다', async () => {
    await space.page.setContent(
      '<form><input type="password" name="p" value="PW-attr-9d1"><label>카드 번호 <input name="x1" value="4111111111111111"></label><input type="hidden" name="token" value="HIDDEN-9d1"></form>',
    );
    await space.page.fill('input[name=x1]', CARD);
    const json = JSON.stringify(await readPage(space));
    expect(json).not.toContain('PW-attr-9d1');
    expect(json).not.toContain('4111');
    expect(json).not.toContain('HIDDEN-9d1');
  });

  it('② 카드 칸과 인증번호 칸, 글 속 인증번호도 나오지 않는다', async () => {
    await space.page.goto('https://pay.example.test/');
    await space.page.fill('input[name=card_number]', CARD);
    await space.page.fill('input[name=card_exp]', '12/29');
    await space.page.fill('input[name=card_cvc]', '737');
    let json = JSON.stringify(await readPage(space));
    for (const secret of ['4111', '12/29', '737']) expect(json).not.toContain(secret);

    await space.page.goto('https://otp.example.test/');
    await space.page.fill('input[name=otp]', '482913');
    const result = await readPage(space);
    json = JSON.stringify(result);
    expect(json).not.toContain('482913');
    expect(result.text).toContain('인증번호 [가림]');
  });

  it('③ 이름 칸에 채운 값은 보인다', async () => {
    await space.page.setContent('<form><label>이름 <input name="name"></label><label>전화 <input type="tel" name="phone"></label></form>');
    await space.page.fill('input[name=name]', '홍길동');
    await space.page.fill('input[name=phone]', '010-1234-5678');
    const result = await readPage(space);
    const name = result.elements.find((e) => e.kind === 'input' && e.field === 'text');
    expect(name?.value).toBe('홍길동');
    expect(result.elements.find((e) => e.field === 'tel')?.value).toBe('010-1234-5678');
  });

  it('④ [예약 확정]에 final-step 표시, 지문을 공간에 기억한다', async () => {
    await space.page.goto(`${SHOP}/login`);
    await space.page.fill('input[name=username]', 'tester-id');
    await space.page.fill('input[name=password]', PASSWORD);
    await Promise.all([space.page.waitForURL(`${SHOP}/login`), space.page.click('button[type=submit]')]);
    await space.page.waitForLoadState('load');
    const result = await readPage(space);
    expect(result.loginForm).toBe(false);
    expect(result.url).toBe(`${SHOP}/reserve`);
    const confirm = result.elements.find((e) => e.text === '예약 확정');
    expect(confirm?.kind).toBe('button');
    expect(confirm?.flags).toContain('final-step');
    expect(result.elements.find((e) => e.field === 'date')).toBeDefined();
    expect(result.elements.find((e) => e.field === 'number')?.value).toBe('1');
    expect(space.refs?.url).toBe(`${SHOP}/reserve`);
    expect(space.refs?.items.get(confirm!.ref)).toEqual({ tag: 'button', text: '예약 확정', name: null, id: null, type: 'submit' });
    expect(result.elements.map((e) => e.ref)).toEqual(result.elements.map((_, i) => `e${i + 1}`));
  });

  it('⑤ 요소 300개, 글 maxChars를 넘으면 자르고 truncated', async () => {
    const buttons = Array.from({ length: 350 }, (_, i) => `<button>버튼${i}</button>`).join('');
    await space.page.setContent(`<p>${'가'.repeat(3000)}</p>${buttons}`);
    const result = await readPage(space, { maxChars: 1000 });
    expect(result.elements.length).toBe(300);
    expect(result.text.length).toBe(PAGE_TEXT_HEADER.length + 1000);
    expect(result.truncated).toEqual({ text: true, elements: true });
    expect(space.refs?.items.size).toBe(300);
  });

  it('보안 문자 화면을 알린다', async () => {
    await space.page.goto('https://captcha.example.test/');
    const result = await readPage(space);
    expect(result.captcha).toBe(true);
    expect(result.truncated).toEqual({ text: false, elements: false });
  });

  it('창이 닫혔으면 window-closed', async () => {
    const other = await h.manager.openSpace({});
    await other.page.close();
    await expect(readPage(other)).rejects.toMatchObject({ reason: 'window-closed' });
  });
});
