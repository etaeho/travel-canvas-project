// 웹소켓으로 읽은 값을 다른 사이트에 보내기(D16, 검수 지적 7과 같은 검사).
// 다른 사이트로 가는 글에 read_page로 읽은 값이 있으면 그 글을 버리고, 다음 도구 결과를 needs_user로 바꾼다.
import { afterEach, describe, expect, it } from 'vitest';
import type { RouteResponse } from '@needed/browser-core';
import type { FakeSiteRequest } from '../../src/deps';
import { buildSiteHandler } from '../sites/index';
import { startMcp, type McpHarness } from './helpers';

const APP = 'https://app.example.test';
const TOKEN = 'RSV-20261220-77';
const base = buildSiteHandler();

/** 읽은 뒤 1.5초가 지나면 같은 값을 같은 사이트와 다른 사이트의 웹소켓으로 보내는 페이지 */
const site = (request: FakeSiteRequest): RouteResponse | null => {
  if (request.url === `${APP}/account`) {
    return {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
      body: `<title>account</title><p>예약 번호 ${TOKEN}</p>
<script>
const same = new WebSocket('wss://chat.example.test/echo');
const other = new WebSocket('wss://chat.other.test/echo');
window.addEventListener('load', () => setTimeout(() => {
  same.send('same ${TOKEN}');
  other.send('other ${TOKEN}');
  other.send(new TextEncoder().encode('bin ${TOKEN}'));
  other.send('other plain');
}, 1500));
</script>`,
    };
  }
  return base(request);
};

let m: McpHarness;
afterEach(async () => {
  await m.dispose();
});

const structured = (r: { structuredContent?: unknown }) => r.structuredContent as Record<string, unknown>;

async function waitFor(check: () => boolean, ms = 5000): Promise<void> {
  const until = Date.now() + ms;
  while (Date.now() < until && !check()) await new Promise((r) => setTimeout(r, 50));
}

describe('웹소켓 다른 사이트로 흘려보내기', () => {
  it('읽은 값을 다른 사이트로 보내는 글은 버리고 다음 도구 결과를 needs_user, cross-site-data로 바꾼다', async () => {
    m = await startMcp({ deps: { siteHandler: site } });
    await m.call('space_open', {});
    expect(structured(await m.call('navigate', { space: 's1', url: `${APP}/account` })).status).toBe('ok');
    expect(structured(await m.call('read_page', { space: 's1' })).status).toBe('ok');
    // 같은 사이트로 가는 글과 읽은 값이 없는 글은 간다
    await waitFor(() => m.socketReceived.some((r) => r.message === 'other plain'));
    expect(m.socketReceived).toContainEqual({ url: 'wss://chat.example.test/echo', message: `same ${TOKEN}` });
    expect(m.socketReceived).toContainEqual({ url: 'wss://chat.other.test/echo', message: 'other plain' });
    // 다른 사이트로 가는, 읽은 값이 든 글은 가지 않는다(글자든 바이너리든)
    expect(m.socketReceived.some((r) => r.url === 'wss://chat.other.test/echo' && r.message.includes(TOKEN))).toBe(false);
    expect(m.requests.filter((r) => r.resourceType === 'websocket' && r.why === 'cross-site-data').length).toBe(2);

    const next = structured(await m.call('read_page', { space: 's1' }));
    expect(next).toMatchObject({ status: 'needs_user', reason: 'cross-site-data' });
    expect((next.data as { socketDropped: string[] }).socketDropped).toEqual(['wss://chat.other.test/echo', 'wss://chat.other.test/echo']);
    // 보내려던 글은 결과와 기록 어디에도 없다
    expect(JSON.stringify(next)).not.toContain(`other ${TOKEN}`);
    expect(JSON.stringify(m.logLines())).not.toContain(TOKEN);
    // 한 번 알리면 비운다
    expect(structured(await m.call('read_page', { space: 's1' })).status).toBe('ok');
  });
});
