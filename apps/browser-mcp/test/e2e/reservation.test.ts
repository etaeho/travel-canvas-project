// 끝까지 예약 시나리오(06의 BT13 완료 확인 ②③, 05의 BC16·BC6).
// 공간 열기 → 로그인 필요 → (사람이 로그인) → 날짜·이름·전화 채우기 → [예약 확정]에서 needs_user
// → (사람이 누름) → 완료 페이지 읽기. 그동안 비밀값이 어디에도 나오지 않는다.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { refOf, sc, textOf } from '../server/helpers';
import { readAllFiles, searchableText, startE2e, type E2eHarness } from './helpers';

const SHOP = 'https://shop.example.test';
const CONFIRM = `${SHOP}/booking/confirm`;
const PASSWORD = 'PW-7f3a9c';

describe('BC16 가짜 예약 사이트에서 끝까지', () => {
  let h: E2eHarness;
  /** elicitation 처리기가 사람처럼 하는 일. 시나리오 단계마다 바꾼다 */
  let humanStep: () => Promise<void> = async () => {};

  beforeAll(async () => {
    h = await startE2e({
      elicit: async () => {
        await humanStep();
        return { action: 'accept', content: { done: true } };
      },
    });
  });
  afterAll(async () => {
    await h.dispose();
  });

  const confirmRequests = () => h.requests.filter((r) => r.url === CONFIRM && r.outcome === 'fulfilled');

  it('끝까지 돈다. [예약 확정] 요청은 사람이 누를 때 한 번만 간다', async () => {
    // 1. 공간 열기
    const opened = await h.call('space_open', { name: '예약' });
    expect(sc(opened)).toMatchObject({ status: 'ok', space: { id: 's1', name: '예약' } });

    // 2. 예약 폼을 열면 로그인이 필요하다
    const nav = await h.call('navigate', { space: 's1', url: `${SHOP}/reserve` });
    expect(sc(nav)).toMatchObject({ status: 'needs_user', reason: 'login-needed', url: `${SHOP}/login` });
    expect(sc(nav).say).toBe("'예약' 창에서 로그인해 주세요. 마치면 알려 주세요.");

    // 3. 사람이 창에서 로그인한다
    humanStep = async () => {
      const page = h.human('s1');
      await page.fill('input[name=username]', 'tester-id');
      await page.fill('input[name=password]', PASSWORD);
      await page.click('button[type=submit]');
      await page.waitForLoadState('load');
    };
    const login = await h.call('ask_user', { space: 's1', kind: 'login', message: "'예약' 창에서 로그인해 주세요." });
    expect(sc(login)).toMatchObject({ status: 'ok', data: { answer: 'done', loggedIn: true }, url: `${SHOP}/reserve` });

    // 4. 날짜·이름·전화를 채운다
    const form = await h.call('read_page', { space: 's1' });
    expect(sc(form)).toMatchObject({ status: 'ok', url: `${SHOP}/reserve` });
    const date = refOf(form, (e) => e.field === 'date');
    const name = refOf(form, (e) => e.kind === 'input' && e.field === 'text');
    const phone = refOf(form, (e) => e.field === 'tel');
    for (const [ref, text] of [
      [date, '2026-12-20'],
      [name, '홍길동'],
      [phone, '010-0000-0000'],
    ] as const) {
      expect(sc(await h.call('type', { space: 's1', ref, text }))).toMatchObject({ status: 'ok' });
    }
    const filled = await h.call('read_page', { space: 's1' });
    const values = Object.fromEntries(((sc(filled).data?.elements ?? []) as { ref: string; value?: string }[]).map((e) => [e.ref, e.value]));
    expect([values[date], values[name], values[phone]]).toEqual(['2026-12-20', '홍길동', '010-0000-0000']);

    // 5. [예약 확정]은 누르지 않는다. Enter로 보내기도 막는다
    const button = refOf(filled, (e) => e.text === '예약 확정');
    const click = await h.call('click', { space: 's1', ref: button });
    expect(sc(click)).toMatchObject({ status: 'needs_user', reason: 'final-step', data: { button: '예약 확정' } });
    expect(textOf(click)).toContain("'예약' 창에서 내용을 보시고 [예약 확정]을 직접 눌러 주세요.");
    const enter = await h.call('press_key', { space: 's1', key: 'Enter', ref: phone });
    expect(sc(enter)).toMatchObject({ status: 'needs_user', reason: 'final-step' });
    expect(confirmRequests()).toHaveLength(0);

    // 6. 사람이 창에서 [예약 확정]을 누른다
    humanStep = async () => {
      const page = h.human('s1');
      await page.click('button[type=submit]');
      await page.waitForLoadState('load');
    };
    const pressed = await h.call('ask_user', { space: 's1', kind: 'final-step', message: "'예약' 창에서 [예약 확정]을 직접 눌러 주세요." });
    expect(sc(pressed)).toMatchObject({ status: 'ok', data: { answer: 'done' }, url: CONFIRM });
    expect(confirmRequests()).toHaveLength(1);

    // 7. 완료 페이지를 읽는다
    const done = await h.call('read_page', { space: 's1' });
    expect(sc(done)).toMatchObject({ status: 'ok', url: CONFIRM });
    expect(textOf(done)).toContain('예약 번호 FAKE-0001');
    expect(confirmRequests()).toHaveLength(1);

    await h.call('space_close', { space: 's1' });
  });

  it('바깥으로 나간 요청이 0이고, 대응표에 없는 요청도 0이다', () => {
    expect(h.requests.length).toBeGreaterThan(0);
    expect(h.requests.filter((r) => r.outcome === 'continued')).toEqual([]);
    expect(h.requests.filter((r) => r.outcome === 'aborted' && (r.why === 'missing' || r.why === 'failed'))).toEqual([]);
  });

  it('시나리오의 결과·elicitation·기록·표준 오류에 비밀번호가 없다', () => {
    const texts = [
      ...h.recorded.map((r) => searchableText(r.result)),
      ...h.elicitations.map((e) => JSON.stringify(e)),
      ...readAllFiles(h.config.logDir).map((f) => f.text),
      h.stderr.join(''),
    ];
    expect(texts.filter((t) => t.includes(PASSWORD))).toEqual([]);
    // 사람이 연 [예약 확정]은 기록에 남지 않는다(AI가 부른 도구만 남는다)
    expect(h.logLines().map((l) => l.tool)).toEqual(h.recorded.map((r) => r.tool));
  });
});
