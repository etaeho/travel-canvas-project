// AI 동작 뒤 늦게 보내는 마지막 단계 요청을 다음 도구 결과로 알린다(검수 지적 5).
import { afterEach, describe, expect, it } from 'vitest';
import type { RouteResponse } from '@needed/browser-core';
import { FINAL_STEP_WATCH_MS } from '../../src/browser/space';
import type { FakeSiteRequest } from '../../src/deps';
import { buildSiteHandler } from '../sites/index';
import { startMcp, type McpHarness } from './helpers';

const APP = 'https://late.example.test';
const base = buildSiteHandler();
const site = (request: FakeSiteRequest): RouteResponse | null => {
  if (request.url === `${APP}/`) {
    return {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
      body: `<title>late</title><button onclick="setTimeout(() => fetch('/payment', { method: 'POST' }), 600)">담기</button>`,
    };
  }
  if (request.url === `${APP}/payment`) return { status: 200, headers: { 'content-type': 'text/plain' }, body: 'paid' };
  return base(request);
};

let m: McpHarness;
let clock = Date.UTC(2026, 11, 15, 1, 0, 0);
afterEach(async () => {
  await m.dispose();
});

const structured = (r: { structuredContent?: unknown }) => r.structuredContent as Record<string, unknown>;
const paid = () => m.requests.filter((r) => r.url === `${APP}/payment` && r.outcome === 'fulfilled').length;

async function clickAdd(): Promise<void> {
  await m.call('space_open', {});
  await m.call('navigate', { space: 's1', url: `${APP}/` });
  const page = structured(await m.call('read_page', { space: 's1' }));
  const ref = ((page.data as { elements: { ref: string; text: string }[] }).elements.find((e) => e.text === '담기'))!.ref;
  expect(structured(await m.call('click', { space: 's1', ref })).status).toBe('ok');
}

describe('늦은 마지막 단계 요청', () => {
  it('끊고, 다음 도구 결과를 needs_user, final-step으로 알린다', async () => {
    m = await startMcp({ deps: { siteHandler: site, now: () => clock } });
    await clickAdd();
    await new Promise((r) => setTimeout(r, 1200));
    expect(paid()).toBe(0);
    const next = structured(await m.call('read_page', { space: 's1' }));
    expect(next).toMatchObject({ status: 'needs_user', reason: 'final-step' });
    expect((next.data as { lateFinalStep: string[] }).lateFinalStep).toEqual([`${APP}/payment`]);
    // 한 번 알리면 비운다
    expect(structured(await m.call('read_page', { space: 's1' })).status).toBe('ok');
  });

  it('지켜보는 시간이 지나면 막지 않는다', async () => {
    m = await startMcp({ deps: { siteHandler: site, now: () => clock } });
    await clickAdd();
    clock += FINAL_STEP_WATCH_MS + 1;
    await new Promise((r) => setTimeout(r, 1200));
    expect(paid()).toBe(1);
  });
});
