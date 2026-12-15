// 보안 검수 지적을 고친 것의 시험(검수 지적 2, 5, 7, 10). 동작 도구를 가짜 사이트에서 부른다.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { RouteResponse } from '@needed/browser-core';
import { click } from '../../src/actions/click';
import { navigate } from '../../src/actions/navigate';
import type { Space } from '../../src/browser/space';
import type { FakeSiteRequest } from '../../src/deps';
import { readPage } from '../../src/page/read';
import { makeHarness, type Harness } from '../browser/helpers';
import { buildSiteHandler } from '../sites/index';

const APP = 'https://app.example.test';
const HTML = 'text/html; charset=utf-8';

/** 시험마다 쓰는 짧은 페이지. 그 밖은 가짜 사이트 묶음이 답한다 */
const PAGES: Record<string, string> = {
  [`${APP}/icon`]: `<title>icon</title>
<button id="icon" onclick="fetch('/api/like', { method: 'POST' })"><svg width="16" height="16"><rect width="16" height="16"/></svg></button>
<button onclick="fetch('/api/cart/add', { method: 'POST' })">담기</button>`,
  [`${APP}/reserve-api`]: `<title>reserve</title>
<button onclick="fetch('/api/reservations', { method: 'POST' })">다음</button>`,
};

let h: Harness;
let clock = Date.UTC(2026, 11, 15, 1, 0, 0);

function site(base = buildSiteHandler()) {
  return (request: FakeSiteRequest): RouteResponse | null => {
    const page = PAGES[request.url];
    if (page) return { status: 200, headers: { 'content-type': HTML }, body: page };
    if (request.url.startsWith(`${APP}/api/`)) return { status: 200, headers: { 'content-type': 'application/json' }, body: '{}' };
    return base(request);
  };
}

beforeEach(() => {
  h = makeHarness({
    deps: {
      siteHandler: site(),
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
      },
    },
  });
});
afterEach(async () => {
  await h.dispose();
});

const posted = (url: string) => h.requests.filter((r) => r.url === url && r.method === 'POST' && r.outcome === 'fulfilled').length;

async function refWhere(space: Space, pick: (e: { text: string; kind: string }) => boolean): Promise<string> {
  const page = await readPage(space);
  const el = page.elements.find(pick);
  if (!el) throw new Error(`요소 없음: ${page.elements.map((e) => `${e.kind}:${e.text}`).join(', ')}`);
  return el.ref;
}

describe('검수 지적 2: 마지막 단계 판단을 넓힘', () => {
  it('글자 없는 아이콘 버튼을 누른 뒤 GET이 아닌 요청이 나가면 끊고 needs_user', async () => {
    const space = await h.manager.openSpace({});
    await navigate(space, `${APP}/icon`, h.manager.limiter);
    const out = await click(space, await refWhere(space, (e) => e.kind === 'button' && e.text === ''), h.manager.limiter);
    expect(out).toMatchObject({ status: 'needs_user', reason: 'final-step' });
    expect(posted(`${APP}/api/like`)).toBe(0);
  });

  it('글자가 있는 보통 버튼의 POST(장바구니 담기)는 보낸다', async () => {
    const space = await h.manager.openSpace({});
    await navigate(space, `${APP}/icon`, h.manager.limiter);
    const out = await click(space, await refWhere(space, (e) => e.text === '담기'), h.manager.limiter);
    expect(out.status).toBe('ok');
    expect(posted(`${APP}/api/cart/add`)).toBe(1);
  });

  it('AI가 누른 뒤 /api/reservations로 가는 POST는 끊는다', async () => {
    const space = await h.manager.openSpace({});
    await navigate(space, `${APP}/reserve-api`, h.manager.limiter);
    const out = await click(space, await refWhere(space, (e) => e.text === '다음'), h.manager.limiter);
    expect(out).toMatchObject({ status: 'needs_user', reason: 'final-step' });
    expect(posted(`${APP}/api/reservations`)).toBe(0);
  });
});
