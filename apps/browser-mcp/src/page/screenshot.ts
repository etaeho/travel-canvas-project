// screenshot 처리(05의 4-7절). 비밀 칸을 검은 상자로 덮고 찍는다. 사진은 파일로 남기지 않는다.
// 덮을 칸을 못 찾으면 사진을 주지 않는다(screenshot-mask-failed).
import type { Frame, Locator } from 'playwright';
import { classifyField } from '@needed/browser-core';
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

/** 한 틀의 덮을 칸. 같은 요소를 못 찾으면 null */
async function frameMasks(frame: Frame): Promise<Locator[] | null> {
  const list = await inspectList(frame);
  const secrets = list.filter((el) => classifyField(el) === 'secret');
  const paths = await elementPaths(frame, secrets);
  if (paths === null) return null;
  return [frame.locator(ALWAYS_MASK), ...paths.map((p) => frame.locator(`xpath=${p}`))];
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
