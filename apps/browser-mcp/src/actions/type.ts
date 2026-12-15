// type(05의 4-4절). 결과에는 글자 수만 넣는다. 쓴 글은 결과·오류·기록 어디에도 넣지 않는다.
import { classifyField, looksLikeCardNumber, type RateLimiter } from '@needed/browser-core';
import type { Space } from '../browser/space';
import { openPage } from '../page/read';
import { inspectOne, settled } from '../page/scripts';
import { ToolError, type ToolOutcome } from '../types';
import { SAY, errorOutcome, fieldName, locatorOf, matchRef, outcome, runAiAction, sameElement } from './common';

export const MAX_TEXT_CHARS = 1000;

/** keyboard.type으로 쓸 수 없어 fill로 쓰는 칸 */
const FILL_TYPES = ['date', 'datetime-local', 'month', 'week', 'time', 'color', 'range'];
/** 글을 쓸 수 없는 input */
const NOT_TEXT_INPUTS = ['submit', 'button', 'image', 'reset', 'checkbox', 'radio'];

export async function typeText(space: Space, ref: string, text: string, clear: boolean, limiter: RateLimiter): Promise<ToolOutcome> {
  try {
    const page = openPage(space);
    // 1. 줄바꿈·길이
    if (/[\r\n]/.test(text)) {
      return await outcome(space, 'refused', 'newline-in-text', { say: '줄바꿈은 쓰지 않습니다. 보내기는 press_key Enter로 따로 하세요.' });
    }
    if ([...text].length > MAX_TEXT_CHARS) return await outcome(space, 'refused', 'text-too-long');
    // 2. 카드 번호 모양 글은 어느 칸에도 쓰지 않는다
    if (looksLikeCardNumber(text)) {
      return await outcome(space, 'refused', 'card-number-text', { say: '카드 번호는 사용자가 직접 채웁니다.' });
    }
    // 3. 번호 맞추기. 칸이 아니면 unknown-ref
    const el = await matchRef(space, ref);
    const typable =
      (el.tag === 'input' && !NOT_TEXT_INPUTS.includes(el.type ?? '')) ||
      el.tag === 'textarea' ||
      (el.tag !== 'select' && (el.role === 'textbox' || el.role === 'searchbox'));
    if (!typable) throw new ToolError('unknown-ref', `${ref}는 글을 쓰는 칸이 아닙니다.`);
    // 4. 비밀 칸, 파일 칸
    const kind = classifyField(el);
    if (kind === 'secret') return await outcome(space, 'refused', 'secret-field', { say: SAY.secret(fieldName(el)) });
    if (kind === 'file') return await outcome(space, 'refused', 'file-input');
    // 다른 사이트에서 읽은 값을 이 사이트(또는 폼을 보낼 사이트)에 쓰지 않는다(검수 지적 7)
    const targets = [space.currentUrl(), ...(el.form?.action ? [el.form.action] : [])];
    if (space.foreignToken(text, targets) !== null) {
      return await outcome(space, 'needs_user', 'cross-site-data', { say: SAY.crossSiteText(space) });
    }

    // 5. 초점을 두고, 초점 요소가 그 칸인지 다시 본 뒤 쓴다
    const locator = await locatorOf(space, el);
    await locator.focus();
    const focused = await settled(page, () => inspectOne(page, { mode: 'focused' }));
    if (!focused || !sameElement(focused, el) || classifyField(focused) === 'secret') {
      throw new ToolError('stale-ref', '칸에 초점을 두지 못했습니다. 페이지를 다시 읽으세요.');
    }
    const stopped = await runAiAction(space, limiter, async () => {
      if (el.tag === 'input' && FILL_TYPES.includes(el.type ?? '')) {
        await locator.fill(text);
        return;
      }
      if (clear) {
        await locator.fill('');
      } else {
        // 덧붙이기: 커서를 끝으로 옮긴다
        await locator.press(el.tag === 'textarea' ? 'ControlOrMeta+End' : 'End');
      }
      await page.keyboard.type(text);
    }, { hideMessage: true });
    if (stopped) return stopped;
    // 6. 결과에는 글자 수만
    return await outcome(space, 'ok', undefined, { data: { ref, chars: [...text].length } });
  } catch (error) {
    return errorOutcome(space, error, { hideMessage: true });
  }
}
