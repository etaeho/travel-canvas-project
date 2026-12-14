// 쓰기 시험(06의 BT09 완료 확인 ①, 05의 4-4절, BC5).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { navigate } from '../../src/actions/navigate';
import { typeText } from '../../src/actions/type';
import type { Space } from '../../src/browser/space';
import { readPage } from '../../src/page/read';
import { loginAsHuman, makeClockHarness, type ClockHarness } from './helpers';

const SHOP = 'https://shop.example.test';
let h: ClockHarness;
let space: Space;

beforeEach(async () => {
  h = makeClockHarness();
  space = await h.manager.openSpace({ name: '쓰기' });
});
afterEach(async () => {
  await h.dispose();
});

async function refWhere(pred: (e: import('../../src/types').PageElement) => boolean): Promise<string> {
  const page = await readPage(space);
  const el = page.elements.find(pred);
  if (!el) throw new Error('요소 없음');
  return el.ref;
}

describe('typeText', () => {
  it('BC5 비밀번호 칸 → refused, secret-field, 칸 값 그대로', async () => {
    await navigate(space, `${SHOP}/login`, h.manager.limiter);
    await space.page.fill('input[name=password]', 'PW-7f3a9c');
    const ref = await refWhere((e) => e.field === 'secret');
    const out = await typeText(space, ref, 'guess-1234', true, h.manager.limiter);
    expect(out).toMatchObject({ status: 'refused', reason: 'secret-field' });
    expect(out.say).toContain('칸은 사용자가 직접 채웁니다');
    expect(await space.page.inputValue('input[name=password]')).toBe('PW-7f3a9c');
    expect(JSON.stringify(out)).not.toContain('guess-1234');
  });

  it('BC5 카드 칸 → refused, secret-field', async () => {
    await navigate(space, 'https://pay.example.test/', h.manager.limiter);
    const ref = await refWhere((e) => e.field === 'secret');
    expect(await typeText(space, ref, '1234', true, h.manager.limiter)).toMatchObject({ status: 'refused', reason: 'secret-field' });
    expect(await space.page.inputValue('input[name=card_number]')).toBe('');
  });

  it('BC5 카드 번호 모양 글은 어느 칸에도 쓰지 않는다', async () => {
    await space.page.setContent('<input name="memo">');
    const ref = await refWhere((e) => e.kind === 'input');
    const out = await typeText(space, ref, '카드 4111-1111-1111-1111', true, h.manager.limiter);
    expect(out).toMatchObject({ status: 'refused', reason: 'card-number-text' });
    expect(JSON.stringify(out)).not.toContain('4111');
    expect(await space.page.inputValue('input[name=memo]')).toBe('');
  });

  it('예약 폼의 이름·전화를 쓴다. 결과에는 글자 수만', async () => {
    await loginAsHuman(space.page);
    const name = await refWhere((e) => e.field === 'text');
    const out = await typeText(space, name, '홍길동', true, h.manager.limiter);
    expect(out).toMatchObject({ status: 'ok', data: { ref: name, chars: 3 } });
    expect(JSON.stringify(out)).not.toContain('홍길동');
    const phone = await refWhere((e) => e.field === 'tel');
    expect((await typeText(space, phone, '010-1234-5678', true, h.manager.limiter)).status).toBe('ok');
    const date = await refWhere((e) => e.field === 'date');
    expect((await typeText(space, date, '2026-12-20', true, h.manager.limiter)).status).toBe('ok');
    expect(await space.page.inputValue('input[name=name]')).toBe('홍길동');
    expect(await space.page.inputValue('input[name=phone]')).toBe('010-1234-5678');
    expect(await space.page.inputValue('input[name=date]')).toBe('2026-12-20');
  });

  it('clear가 거짓이면 뒤에 덧붙인다', async () => {
    await space.page.setContent('<input name="memo" value="앞">');
    const ref = await refWhere((e) => e.kind === 'input');
    await typeText(space, ref, '뒤', false, h.manager.limiter);
    expect(await space.page.inputValue('input[name=memo]')).toBe('앞뒤');
    await typeText(space, ref, '새', true, h.manager.limiter);
    expect(await space.page.inputValue('input[name=memo]')).toBe('새');
  });

  it('줄바꿈·긴 글 거부, 칸이 아니면 unknown-ref, 파일 칸 거부', async () => {
    await space.page.setContent('<input name="memo"><button>버튼</button><input type="file" name="f">');
    const page = await readPage(space);
    const [memo, button, file] = page.elements.map((e) => e.ref);
    expect(await typeText(space, memo!, '첫줄\n둘째줄', true, h.manager.limiter)).toMatchObject({ status: 'refused', reason: 'newline-in-text' });
    expect(await typeText(space, memo!, '가'.repeat(1001), true, h.manager.limiter)).toMatchObject({ status: 'refused', reason: 'text-too-long' });
    expect(await typeText(space, button!, '글', true, h.manager.limiter)).toMatchObject({ status: 'error', reason: 'unknown-ref' });
    expect(await typeText(space, file!, 'a.txt', true, h.manager.limiter)).toMatchObject({ status: 'refused', reason: 'file-input' });
  });
});
