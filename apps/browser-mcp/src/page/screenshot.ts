// screenshot 처리(05의 4-7절). 비밀 칸을 검은 상자로 덮고 찍는다. 사진은 파일로 남기지 않는다.
// 페이지 글 속 카드 번호·인증번호도 그 글을 가진 요소째 덮는다(검수 지적 6).
// 덮을 칸을 못 찾으면 사진을 주지 않는다(screenshot-mask-failed).
import type { Frame, Locator } from 'playwright';
import { classifyField, maskSecretText } from '@needed/browser-core';
import type { Space } from '../browser/space';
import { ToolError } from '../types';
import { openPage } from './read';
import { inspectList, elementPaths, settled } from './scripts';

export const SCREENSHOT_QUALITY = 70;
export const MASK_COLOR = '#000000';

/**
 * 목록 판단과 상관없이 늘 덮는 칸. 그림자 DOM 안의 칸도 찾는다(Playwright의 CSS는 그림자 DOM을 뚫는다).
 */
const ALWAYS_MASK = [
  'input[type=password]',
  'input[autocomplete^="cc-"]',
  'input[autocomplete="one-time-code"]',
  'input[autocomplete*="password"]',
].join(', ');

export interface ScreenshotResult {
  /** JPEG */
  image: Buffer;
  url: string;
}

/**
 * 숫자 넷 이상이 든 글을 가진 요소와 칸(검수 지적 6). 그 요소의 글, 둘레(부모) 글, XPath를 준다.
 * 칸은 비밀번호·숨긴 칸을 빼고 값을 글로 준다. 판단은 서버의 maskSecretText가 한다.
 */
const DIGIT_TEXT_JS = `(() => {
  const MAX = 3000;
  const DIGITS = /[0-9\\uFF10-\\uFF19]/g;
  const enough = (t) => ((t || '').match(DIGITS) || []).length >= 4;
  const pathOf = (el) => {
    const steps = [];
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      let i = 1;
      for (let s = e.previousElementSibling; s; s = s.previousElementSibling) if (s.tagName === e.tagName) i++;
      steps.unshift(e.tagName.toLowerCase() + '[' + i + ']');
    }
    return '/' + steps.join('/');
  };
  const out = [];
  const seen = new Set();
  const add = (el, own) => {
    if (!el || seen.has(el) || out.length >= MAX) return;
    seen.add(el);
    const around = el.parentElement ? el.parentElement.innerText || el.parentElement.textContent || '' : '';
    out.push({ path: pathOf(el), own: own.slice(0, 500), around: around.slice(0, 1000) });
  };
  if (document.body) {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n && out.length < MAX; n = walker.nextNode()) {
      if (enough(n.textContent)) add(n.parentElement, n.parentElement.innerText || n.textContent || '');
    }
  }
  for (const el of document.querySelectorAll('input, textarea')) {
    const type = (el.getAttribute('type') || '').toLowerCase();
    if (type === 'password' || type === 'hidden' || type === 'file') continue;
    if (enough(el.value)) add(el, String(el.value));
  }
  return out;
})()`;

/** 전각 숫자를 보통 숫자로 */
const plainDigits = (t: string) => t.replace(/[\uFF10-\uFF19]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));

/** 이 글을 가려야 하는가. 그 요소의 글이나 둘레 글에서 maskSecretText가 그 숫자를 지우면 참 */
export function hidesSecretText(own: string, around: string): boolean {
  if (maskSecretText(own) !== own) return true;
  const masked = plainDigits(maskSecretText(around));
  const runs = plainDigits(own).match(/\d{4,}/g) ?? [];
  return runs.some((run) => plainDigits(around).includes(run) && !masked.includes(run));
}

/** 한 틀에서 비밀값 모양 글을 가진 요소 */
async function frameTextMasks(frame: Frame): Promise<Locator[]> {
  const items = await frame.evaluate<{ path: string; own: string; around: string }[]>(DIGIT_TEXT_JS);
  return items.filter((i) => hidesSecretText(i.own, i.around)).map((i) => frame.locator(`xpath=${i.path}`));
}

/** 한 틀의 덮을 칸. 같은 요소를 못 찾으면 null */
async function frameMasks(frame: Frame): Promise<Locator[] | null> {
  const list = await inspectList(frame);
  const secrets = list.filter((el) => classifyField(el) === 'secret');
  const paths = await elementPaths(frame, secrets);
  if (paths === null) return null;
  const texts = await frameTextMasks(frame);
  return [frame.locator(ALWAYS_MASK), ...paths.map((p) => frame.locator(`xpath=${p}`)), ...texts];
}

async function collectMasks(space: Space): Promise<Locator[] | null> {
  const masks: Locator[] = [];
  for (const frame of space.page.frames()) {
    if (frame.isDetached()) continue;
    let found: Locator[] | null;
    try {
      found = await frameMasks(frame);
    } catch {
      if (frame.isDetached()) continue;
      return null;
    }
    if (found === null) return null;
    masks.push(...found);
  }
  return masks;
}

export async function takeScreenshot(space: Space): Promise<ScreenshotResult> {
  const page = openPage(space);
  await page.waitForLoadState('load', { timeout: 5_000 }).catch(() => {});
  // 페이지가 바뀌는 중이면 한 번 더 찾는다
  let masks = await settled(page, () => collectMasks(space));
  if (masks === null) masks = await settled(page, () => collectMasks(space));
  if (masks === null) {
    throw new ToolError('screenshot-mask-failed', '비밀 칸을 덮지 못해 사진을 찍지 않았습니다.');
  }
  let image: Buffer;
  try {
    image = await page.screenshot({ type: 'jpeg', quality: SCREENSHOT_QUALITY, mask: masks, maskColor: MASK_COLOR });
  } catch (error) {
    if (space.state !== 'open' || page.isClosed()) throw new ToolError('window-closed', `공간 ${space.id}의 창이 닫혔습니다.`);
    throw new ToolError('screenshot-mask-failed', `사진을 찍지 못했습니다: ${error instanceof Error ? (error.message.split('\n')[0] ?? '') : ''}`);
  }
  space.touch();
  return { image, url: space.currentUrl() };
}
