// 사이트의 알림 창(alert·confirm·prompt) 처리.
// AI 동작 중에 뜬 창은 닫는다(확인을 누르지 않는다). 사람이 쓰는 중에 뜬 창은 사람에게 둔다.
import type { Dialog } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openSpace, refOf, sc, startMcp, type McpHarness } from './helpers';

const CONFIRM_PAGE = `<!doctype html><html><head><title>확인 창</title></head><body>
<button onclick="if (confirm('정말 할까요?')) { document.title = '확인함'; } else { document.title = '취소함'; }">열기</button>
</body></html>`;

describe('AI 동작 중의 알림 창', () => {
  let h: McpHarness;
  beforeAll(async () => {
    h = await startMcp();
  });
  afterAll(async () => {
    await h.dispose();
  });

  it('AI가 누른 버튼이 연 confirm은 닫는다(확인을 누르지 않는다)', async () => {
    const id = await openSpace(h, { name: '확인' });
    const page = h.needed.manager.getSpace(id)!.page;
    await page.setContent(CONFIRM_PAGE);
    const read = await h.call('read_page', { space: id });
    const result = await h.call('click', { space: id, ref: refOf(read, (e) => e.text === '열기') });
    expect(sc(result)).toMatchObject({ status: 'ok' });
    expect(sc(result).title).toBe('취소함');
  });
});

describe('사람이 쓰는 창의 알림 창(창이 보이는 모드)', () => {
  let h: McpHarness;
  beforeAll(async () => {
    h = await startMcp({ deps: { dialogsToUser: true } });
  });
  afterAll(async () => {
    await h.dispose();
  });

  it('사람이 연 알림 창은 그대로 둔다. 그동안 AI 도구는 사용자에게 답을 부탁한다', async () => {
    const id = await openSpace(h, { name: '사람 창' });
    const page = h.needed.manager.getSpace(id)!.page;
    await page.setContent(CONFIRM_PAGE);
    const seen = new Promise<Dialog>((resolve) => page.once('dialog', resolve));
    // 사람이 누른다. 알림 창이 떠 있는 동안 페이지가 멈추므로 기다리지 않고 누른다
    await page.evaluate("setTimeout(() => document.querySelector('button').click(), 10)");
    const dialog = await seen;
    const waiting = await h.call('read_page', { space: id });
    expect(sc(waiting)).toMatchObject({
      status: 'needs_user',
      reason: 'waiting-for-user',
      say: "사용자 확인 대기: '사람 창' 창에 뜬 알림 창에 답해 주세요. 마치면 알려 주세요.",
    });
    // 사람이 확인을 누른다
    await dialog.accept();
    const after = await h.call('read_page', { space: id });
    expect(sc(after)).toMatchObject({ status: 'ok', title: '확인함' });
  });

  it('창이 보이는 모드라도 AI 동작 중에 뜬 창은 닫는다', async () => {
    const id = await openSpace(h, { name: 'AI 창' });
    await h.needed.manager.getSpace(id)!.page.setContent(CONFIRM_PAGE);
    const read = await h.call('read_page', { space: id });
    const result = await h.call('click', { space: id, ref: refOf(read, (e) => e.text === '열기') });
    expect(sc(result)).toMatchObject({ status: 'ok', title: '취소함' });
  });
});
