// press_key(05의 4-5절).
import { checkFinalStep, classifyField, isIconOnly, type ElementInfo, type RateLimiter } from '@needed/browser-core';
import type { Space } from '../browser/space';
import { openPage } from '../page/read';
import { inspectList, inspectOne, settled } from '../page/scripts';
import type { ToolOutcome } from '../types';
import { buttonName, checkPressTarget } from './click';
import {
  SAY,
  errorOutcome,
  fieldName,
  isLoginForm,
  judgePage,
  locatorOf,
  matchRef,
  outcome,
  runAiAction,
  submitsForm,
} from './common';

/** 받는 키(04의 4절). 조합 키는 받지 않는다 */
export const ALLOWED_KEYS = [
  'Enter',
  'Tab',
  'Escape',
  'Backspace',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'PageUp',
  'PageDown',
  'Home',
  'End',
  'Space',
] as const;

export type AllowedKey = (typeof ALLOWED_KEYS)[number];

const isAllowedKey = (key: string): key is AllowedKey => (ALLOWED_KEYS as readonly string[]).includes(key);

const BUTTON_INPUTS = ['submit', 'button', 'image', 'reset'];

function isPressable(el: ElementInfo): boolean {
  if (el.tag === 'a' || el.tag === 'button' || el.tag === 'summary') return true;
  if (el.role === 'button' || el.role === 'link') return true;
  return el.tag === 'input' && BUTTON_INPUTS.includes(el.type ?? '');
}

function isField(el: ElementInfo): boolean {
  if (el.tag === 'input') return !BUTTON_INPUTS.includes(el.type ?? '');
  return el.tag === 'textarea' || el.tag === 'select';
}

const sameForm = (a: ElementInfo['form'], b: ElementInfo['form']) => a !== null && b !== null && JSON.stringify(a) === JSON.stringify(b);

/** 폼 칸에서 Enter: 그 폼이 보내질 때 누를 버튼으로 검사한다 */
async function checkImplicitSubmit(space: Space, focused: ElementInfo): Promise<ToolOutcome | null> {
  if (!focused.form || focused.tag === 'textarea' || focused.tag === 'select') return null;
  const page = space.page;
  const list = await settled(page, () => inspectList(page));
  const button = list.find((e) => submitsForm(e) && sameForm(e.form, focused.form)) ?? null;
  // 기본 버튼이 없어도 폼은 보내질 수 있다. 주소만 든 보내기 버튼으로도 본다
  // 글자는 'Enter'로 둔다. 글자가 비면 아이콘 버튼으로 보아 주소와 상관없이 마지막 단계가 된다
  const bare: ElementInfo = { ...focused, tag: 'button', type: 'submit', text: 'Enter', value: null, ariaLabel: null, title: null, href: null };
  for (const candidate of button ? [button, bare] : [bare]) {
    const final = checkFinalStep(candidate);
    if (final.final) {
      const name = button ? buttonName(button) : '보내기';
      return outcome(space, 'needs_user', 'final-step', { say: SAY.finalStep(space, name), data: { button: name, why: final.why } });
    }
  }
  if (isLoginForm(focused)) return outcome(space, 'needs_user', 'login-needed', { say: SAY.login(space) });
  return null;
}

export async function pressKey(space: Space, key: string, limiter: RateLimiter, ref?: string): Promise<ToolOutcome> {
  try {
    const page = openPage(space);
    // 1. 받는 키
    if (!isAllowedKey(key)) {
      return await outcome(space, 'refused', 'key-not-allowed', { say: `받는 키: ${ALLOWED_KEYS.join(', ')}` });
    }
    // 2. 요소에 초점
    if (ref !== undefined) {
      const el = await matchRef(space, ref);
      await (await locatorOf(space, el)).focus();
    }
    // 3. 초점 요소를 본다
    const focused = await settled(page, () => inspectOne(page, { mode: 'focused' }));
    if (focused && isField(focused) && classifyField(focused) === 'secret') {
      if (key === 'Enter') return await outcome(space, 'needs_user', 'login-needed', { say: SAY.login(space) });
      // 비밀 칸의 값을 바꾸는 키는 쓰는 것이다
      if (key === 'Space' || key === 'Backspace') {
        return await outcome(space, 'refused', 'secret-field', { say: SAY.secret(fieldName(focused)) });
      }
    }
    if (focused && (key === 'Enter' || key === 'Space')) {
      if (isPressable(focused)) {
        const stop = await checkPressTarget(space, focused);
        if (stop) return stop;
      } else if (key === 'Enter' && isField(focused)) {
        const stop = await checkImplicitSubmit(space, focused);
        if (stop) return stop;
      }
    }
    // 4. 누르고 가라앉기를 기다린다
    const before = { page: space.page, url: space.currentUrl() };
    // 글자 없는 아이콘 버튼을 Enter·Space로 누르면 누른 뒤 GET이 아닌 요청을 마지막 단계로 본다
    const strictNonGet = focused !== null && (key === 'Enter' || key === 'Space') && isPressable(focused) && isIconOnly(focused);
    const stopped = await runAiAction(
      space,
      limiter,
      async () => {
        await page.keyboard.press(key);
      },
      { strictNonGet },
    );
    if (stopped) return stopped;
    const judged = await judgePage(space, limiter);
    if (judged) return judged;
    const popup = space.page !== before.page;
    return await outcome(space, 'ok', undefined, { data: { changed: popup || space.currentUrl() !== before.url, popup } });
  } catch (error) {
    return errorOutcome(space, error);
  }
}
