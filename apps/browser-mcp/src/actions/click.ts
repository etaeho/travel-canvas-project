// click(05의 4-3절).
import { checkFinalStep, classifyField, classifyUrl, isIconOnly, type ElementInfo, type RateLimiter } from '@needed/browser-core';
import type { Space } from '../browser/space';
import { openPage } from '../page/read';
import { randomBytes } from 'node:crypto';
import { elementPaths, inspectOne, settled } from '../page/scripts';
import { ToolError, type ToolOutcome } from '../types';
import {
  SAY,
  errorOutcome,
  isLoginForm,
  judgePage,
  locatorOf,
  matchRef,
  outcome,
  runAiAction,
  sameElement,
  submitsForm,
} from './common';

/**
 * 누르는 동안만 거는 지킴(검수 지적 10). 확인한 요소(path)가 아닌 곳에 사람이 아닌 우리 누르기가 닿으면
 * 이벤트를 막는다(기본 동작과 페이지 처리기 모두). 확인과 누르기 사이에 페이지가 요소를 바꿔치기해도
 * 바뀐 요소는 눌리지 않는다. 인자: { path, key }. key 이름의 함수가 지킴을 풀고 막았는지 준다.
 */
const CLICK_GUARD_JS = `(arg) => {
  const target = document.evaluate(arg.path, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
  let hit = false;
  const TYPES = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'auxclick', 'dblclick', 'contextmenu'];
  const guard = (e) => {
    if (!e.isTrusted) return;
    const t = e.target;
    if (target && t && (t === target || (t.nodeType === 1 && target.contains(t)))) return;
    hit = true;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  for (const type of TYPES) window.addEventListener(type, guard, true);
  Object.defineProperty(window, arg.key, {
    configurable: true,
    value: () => {
      for (const type of TYPES) window.removeEventListener(type, guard, true);
      delete window[arg.key];
      return hit;
    },
  });
  return !!target;
}`;

/** 버튼 이름. 사용자에게 보일 문장에 쓴다 */
export function buttonName(el: ElementInfo): string {
  const text = el.text || (el.tag === 'input' ? el.value : null) || el.ariaLabel || el.title || '버튼';
  return text.slice(0, 40);
}

/**
 * 누르거나 Enter·Space로 보낼 요소를 검사한다(05의 4-3절 2~4). 걸리면 결과, 아니면 null.
 * press_key도 쓴다.
 */
export async function checkPressTarget(space: Space, el: ElementInfo): Promise<ToolOutcome | null> {
  const final = checkFinalStep(el);
  if (final.final) {
    const button = buttonName(el);
    return outcome(space, 'needs_user', 'final-step', { say: SAY.finalStep(space, button), data: { button, why: final.why } });
  }
  if (submitsForm(el) && isLoginForm(el)) return outcome(space, 'needs_user', 'login-needed', { say: SAY.login(space) });
  if (el.href !== null) {
    const cls = classifyUrl(el.href);
    if (cls === 'scheme' || cls === 'private-address' || cls === 'bad-url') {
      return outcome(space, 'refused', cls, { say: cls === 'private-address' ? SAY.privateAddress() : SAY.scheme() });
    }
    if (cls === 'logout') return outcome(space, 'needs_user', 'logout', { say: SAY.logout(space) });
  }
  return null;
}

export async function click(space: Space, ref: string, limiter: RateLimiter): Promise<ToolOutcome> {
  try {
    const page = openPage(space);
    // 1. 번호 맞추기
    const el = await matchRef(space, ref);
    if (el.tag === 'input' && classifyField(el) === 'file') return await outcome(space, 'refused', 'file-input');
    // 2~4. 마지막 단계, 로그인 폼, 링크
    const stop = await checkPressTarget(space, el);
    if (stop) return stop;

    // 5. 화면 안으로 옮기고, 가운데 좌표의 요소가 같은지 다시 본 뒤 누른다
    const locator = await locatorOf(space, el);
    await locator.scrollIntoViewIfNeeded();
    const box = await locator.boundingBox();
    if (!box) throw new ToolError('stale-ref', '요소가 보이지 않습니다. 페이지를 다시 읽으세요.');
    const x = Math.round(box.x + box.width / 2);
    const y = Math.round(box.y + box.height / 2);
    const there = await settled(page, () => inspectOne(page, { mode: 'point', x, y }));
    if (!there || !sameElement(there, el)) {
      throw new ToolError('stale-ref', '누를 자리에 다른 요소가 있습니다. 페이지를 다시 읽으세요.');
    }

    const before = { page: space.page, url: space.currentUrl() };
    // 누르는 동안 확인한 요소가 아닌 곳에 닿는 누르기를 막는다(바꿔치기)
    const path = (await elementPaths(page, [el]))?.[0];
    const key = `_${randomBytes(8).toString('hex')}`;
    if (!path || !(await page.evaluate<boolean>(`(${CLICK_GUARD_JS})(${JSON.stringify({ path, key })})`))) {
      throw new ToolError('stale-ref', '누를 요소를 다시 찾지 못했습니다. 페이지를 다시 읽으세요.');
    }

    // 글자 없는 아이콘 버튼은 무엇을 하는지 알 수 없다. 누른 뒤 GET이 아닌 요청이 나가면 마지막 단계로 본다
    const stopped = await runAiAction(
      space,
      limiter,
      async () => {
        await page.mouse.click(x, y);
        const swapped = await page
          .evaluate<boolean>(`(() => { const f = window[${JSON.stringify(key)}]; return typeof f === 'function' ? f() : false; })()`)
          .catch(() => false);
        if (swapped) throw new ToolError('stale-ref', '누르는 사이 그 자리의 요소가 바뀌어 누르지 않았습니다. 페이지를 다시 읽으세요.');
      },
      { strictNonGet: isIconOnly(el) },
    );
    const popup = space.page !== before.page;
    if (stopped) return withPopup(stopped, popup);
    // 6~7. 끝난 페이지
    const judged = await judgePage(space, limiter);
    if (judged) return withPopup(judged, popup);
    return await outcome(space, 'ok', undefined, { data: { changed: popup || space.currentUrl() !== before.url, popup } });
  } catch (error) {
    return errorOutcome(space, error);
  }
}

function withPopup(out: ToolOutcome, popup: boolean): ToolOutcome {
  if (popup) out.data = { ...out.data, popup: true };
  return out;
}

