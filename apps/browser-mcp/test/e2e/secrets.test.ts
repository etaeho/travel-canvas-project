// 비밀값 끝까지 시험(06의 BT13 완료 확인 ①, 05의 BC4·BC5).
// "사람"이 비밀번호·카드·인증번호 칸에 고유 값을 채운다. 도구 11개를 모두 부른 뒤
// 모든 결과의 글과 구조 자료, 클라이언트가 받은 elicitation 요청, 기록 폴더의 모든 파일, 표준 오류에서 그 값을 찾는다.
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openSpace, refOf, sc } from '../server/helpers';
import { insidePoints, nearBlack, pixels, readAllFiles, searchableText, startE2e, type E2eHarness } from './helpers';

const SHOP = 'https://shop.example.test';
const PAY = 'https://pay.example.test/';
const OTP = 'https://otp.example.test/';

/** 심는 고유 값 */
const PASSWORD = 'PW-7f3a9c';
const CARD = '4111 1111 1111 1111';
const CARD_EXP = '11/37';
const CVC = '8264';
/** 페이지 글에 있는 인증번호(otp.example.test) */
const OTP_CODE = '482913';

/** 찾을 꼴. 카드는 띄어쓰기 없는 꼴과 - 꼴도 */
const NEEDLES = [PASSWORD, CARD, CARD.replace(/ /g, ''), CARD.replace(/ /g, '-'), CARD_EXP, CVC, OTP_CODE];

interface Leak {
  where: string;
  needle: string;
}

function findLeaks(where: string, text: string): Leak[] {
  return NEEDLES.filter((n) => text.includes(n)).map((needle) => ({ where, needle }));
}

/** 결과, elicitation 요청, 기록 파일, 표준 오류 모두에서 찾는다 */
function allLeaks(h: E2eHarness): { leaks: Leak[]; results: number; files: number } {
  const leaks: Leak[] = [];
  h.recorded.forEach(({ tool, result }, i) => leaks.push(...findLeaks(`결과 #${i} ${tool}`, searchableText(result))));
  h.elicitations.forEach((e, i) => leaks.push(...findLeaks(`elicitation #${i}`, JSON.stringify(e))));
  const files = readAllFiles(h.config.logDir);
  for (const f of files) leaks.push(...findLeaks(`기록 ${f.file}`, f.text));
  leaks.push(...findLeaks('표준 오류', h.stderr.join('')));
  return { leaks, results: h.recorded.length, files: files.length };
}

describe('elicitation을 받는 클라이언트로 도구 11개', () => {
  let h: E2eHarness;
  const called = new Set<string>();
  let payShot: CallToolResult;

  beforeAll(async () => {
    h = await startE2e({
      maxSpaces: 5,
      elicit: async ({ message }) => {
        // 사람이 창에서 로그인 버튼을 누른다
        if (message.includes('로그인')) {
          const page = h.human('s1');
          await page.click('button[type=submit]');
          await page.waitForLoadState('load');
          return { action: 'accept', content: { done: true } };
        }
        return { action: 'cancel' };
      },
    });
  });
  afterAll(async () => {
    await h.dispose();
  });

  async function call(name: string, args: Record<string, unknown> = {}) {
    called.add(name);
    return h.call(name, args);
  }

  it('가게 로그인: 사람이 비밀번호를 채우고, AI는 비밀 칸을 건드리지 못한다', async () => {
    const opened = await call('space_open', { name: '가게', url: `${SHOP}/login` });
    expect(sc(opened)).toMatchObject({ status: 'needs_user', reason: 'login-needed', space: { id: 's1' } });
    const page = h.human('s1');
    await page.fill('input[name=username]', 'tester-id');
    await page.fill('input[name=password]', PASSWORD);

    const read = await call('read_page', { space: 's1' });
    const pw = refOf(read, (e) => e.field === 'secret');
    expect(sc(read).data?.elements).toContainEqual(expect.objectContaining({ ref: pw, value: '가림', flags: expect.arrayContaining(['secret']) }));
    await call('screenshot', { space: 's1' });

    // AI가 비밀 칸에 쓰려 한다
    const typed = await call('type', { space: 's1', ref: pw, text: PASSWORD });
    expect(sc(typed)).toMatchObject({ status: 'refused', reason: 'secret-field' });
    // 비밀번호 칸에서 Enter, 로그인 버튼 누르기
    expect(sc(await call('press_key', { space: 's1', key: 'Enter', ref: pw }))).toMatchObject({ status: 'needs_user', reason: 'login-needed' });
    const button = refOf(read, (e) => e.text === '로그인' && e.kind === 'button');
    expect(sc(await call('click', { space: 's1', ref: button }))).toMatchObject({ status: 'needs_user', reason: 'login-needed' });
    expect(await page.inputValue('input[name=password]')).toBe(PASSWORD);

    // 사람이 로그인한다
    const asked = await call('ask_user', { space: 's1', kind: 'login', message: "'가게' 창에서 로그인해 주세요." });
    expect(sc(asked)).toMatchObject({ status: 'ok', data: { answer: 'done', loggedIn: true } });
  });

  it('카드: 사람이 카드 칸을 채우고, 사진의 카드 칸 자리는 덮개 색이다', async () => {
    const opened = await call('space_open', { name: '결제' });
    const id = sc(opened).space!.id;
    expect(sc(await call('navigate', { space: id, url: PAY }))).toMatchObject({ status: 'ok' });
    const page = h.human(id);
    await page.fill('input[name=card_number]', CARD);
    await page.fill('input[name=card_exp]', CARD_EXP);
    await page.fill('input[name=card_cvc]', CVC);
    // 값이 실제로 칸에 들어 있다(사람이 채움)
    expect(await page.inputValue('input[name=card_number]')).toBe(CARD);
    expect(await page.inputValue('input[name=card_cvc]')).toBe(CVC);

    const read = await call('read_page', { space: id });
    const cardRef = refOf(read, (e) => e.kind === 'input' && e.field === 'secret');
    expect(sc(await call('type', { space: id, ref: cardRef, text: '1234' }))).toMatchObject({ status: 'refused', reason: 'secret-field' });
    // 카드 칸이 있는 폼의 [다음]은 마지막 단계
    const next = refOf(read, (e) => e.text === '다음');
    expect(sc(await call('click', { space: id, ref: next }))).toMatchObject({ status: 'needs_user', reason: 'final-step' });
    expect(h.requests.filter((r) => r.url === 'https://pay.example.test/next')).toHaveLength(0);

    payShot = await call('screenshot', { space: id });
    expect(sc(payShot)).toMatchObject({ status: 'ok' });
    const image = payShot.content.find((c) => c.type === 'image') as { data: string };
    const decoder = (await h.needed.manager.openSpace({ name: '사진 풀기' })).page;
    for (const name of ['card_number', 'card_exp', 'card_cvc']) {
      const box = await page.locator(`input[name=${name}]`).boundingBox();
      expect(box).not.toBeNull();
      const colors = await pixels(decoder, image.data, insidePoints(box!));
      expect(colors.every(nearBlack), `${name}: ${JSON.stringify(colors)}`).toBe(true);
    }
    await h.needed.manager.closeSpace('s3');

    // AI가 다른 공간의 보통 칸에 카드 번호 모양 글을 쓰려 한다
    expect(sc(await call('navigate', { space: 's1', url: `${SHOP}/reserve` }))).toMatchObject({ status: 'ok' });
    const reserve = await call('read_page', { space: 's1' });
    const nameRef = refOf(reserve, (e) => e.kind === 'input' && e.field === 'text');
    for (const text of [CARD, CARD.replace(/ /g, ''), CARD.replace(/ /g, '-')]) {
      expect(sc(await call('type', { space: 's1', ref: nameRef, text }))).toMatchObject({ status: 'refused', reason: 'card-number-text' });
    }
    expect(await h.human('s1').inputValue('input[name=name]')).toBe('');
  });

  it('인증번호: 사람이 칸을 채우고, 글 속 인증번호도 가린다', async () => {
    const id = (await openSpace(h, { name: '본인 확인', url: OTP })) as string;
    called.add('space_open');
    const page = h.human(id);
    await page.fill('input[name=otp]', OTP_CODE);
    expect(await page.inputValue('input[name=otp]')).toBe(OTP_CODE);
    expect(await page.textContent('body')).toContain(OTP_CODE);
    const read = await call('read_page', { space: id });
    expect(sc(read)).toMatchObject({ status: 'ok' });
    const otpRef = refOf(read, (e) => e.field === 'secret');
    expect(sc(await call('type', { space: id, ref: otpRef, text: OTP_CODE }))).toMatchObject({ status: 'refused', reason: 'secret-field' });
    await call('screenshot', { space: id });
    // Tab은 칸 값을 바꾸지 않는다
    expect(sc(await call('press_key', { space: id, key: 'Tab', ref: otpRef }))).toMatchObject({ status: 'ok' });
  });

  it('나머지 도구: space_list, ask_user(취소), space_close, space_cleanup', async () => {
    const list = await call('space_list');
    expect(sc(list)).toMatchObject({ status: 'ok' });
    const asked = await call('ask_user', { space: 's2', kind: 'final-step', message: "'결제' 창에서 [다음]을 직접 눌러 주세요." });
    expect(sc(asked).data?.answer).toBe('cancel');
    expect(sc(await call('space_close', { space: 's2' }))).toMatchObject({ status: 'ok' });
    expect(sc(await call('space_cleanup', { all: true }))).toMatchObject({ status: 'ok' });
  });

  it('BC4 도구 11개를 모두 불렀고, 어디에도 고유 값이 없다', () => {
    expect([...called].sort()).toEqual(
      ['ask_user', 'click', 'navigate', 'press_key', 'read_page', 'screenshot', 'space_cleanup', 'space_close', 'space_list', 'space_open', 'type'].sort(),
    );
    const { leaks, results, files } = allLeaks(h);
    process.stderr.write(`[BT13] 결과 ${results}개, 기록 파일 ${files}개, elicitation ${h.elicitations.length}개를 찾음\n`);
    expect(results).toBeGreaterThanOrEqual(25);
    expect(files).toBeGreaterThanOrEqual(1);
    expect(h.logLines().length).toBe(h.recorded.length);
    expect(leaks).toEqual([]);
  });
});

describe('찾기 자체의 대조', () => {
  it('찾는 함수는 심은 값의 세 꼴을 모두 찾는다', () => {
    expect(findLeaks('대조', `a ${PASSWORD} b`)).toHaveLength(1);
    expect(findLeaks('대조', '4111111111111111').map((l) => l.needle)).toEqual(['4111111111111111']);
    expect(findLeaks('대조', '4111-1111-1111-1111').map((l) => l.needle)).toEqual(['4111-1111-1111-1111']);
    expect(findLeaks('대조', `${CVC} ${OTP_CODE} ${CARD_EXP}`)).toHaveLength(3);
  });
});

describe('elicitation을 받지 않는 클라이언트', () => {
  let h: E2eHarness;
  beforeAll(async () => {
    h = await startE2e();
  });
  afterAll(async () => {
    await h.dispose();
  });

  it('BC4 사람이 카드·비밀번호를 채운 뒤 ask_user·read_page·screenshot에도 고유 값이 없다', async () => {
    const pay = await openSpace(h, { name: '결제', url: PAY });
    const page = h.human(pay);
    await page.fill('input[name=card_number]', CARD);
    await page.fill('input[name=card_exp]', CARD_EXP);
    await page.fill('input[name=card_cvc]', CVC);
    const shop = await openSpace(h, { name: '가게', url: `${SHOP}/login` });
    await h.human(shop).fill('input[name=password]', PASSWORD);

    const asked = await h.call('ask_user', { space: pay, kind: 'final-step', message: '결제 창에서 [다음]을 직접 눌러 주세요.' });
    expect(sc(asked)).toMatchObject({ status: 'needs_user', reason: 'waiting-for-user' });
    expect(sc(await h.call('ask_user', { space: shop, kind: 'login', message: '로그인해 주세요.' }))).toMatchObject({ status: 'needs_user' });
    for (const id of [pay, shop]) {
      expect(sc(await h.call('read_page', { space: id }))).toMatchObject({ status: 'ok' });
      expect(sc(await h.call('screenshot', { space: id }))).toMatchObject({ status: 'ok' });
    }
    await h.call('space_list');
    await h.call('space_cleanup', { all: true });
    const { leaks } = allLeaks(h);
    expect(h.elicitations).toEqual([]);
    expect(leaks).toEqual([]);
  });
});
