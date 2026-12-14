// 가짜 실행기 시험. 브라우저 없이 대응표로 답한다(WT15 등에서 쓴다).
import { describe, expect, it } from 'vitest';
import { checkUrl } from '../../src/guard/url-guard';
import { createFakeRunner } from '../../src/browser/fake-runner';
import { fixtureRoutes } from '../../src/fixtures/index';

const guard = (url: string) => checkUrl(url).ok;
const signal = () => new AbortController().signal;

describe('가짜 실행기', () => {
  it('대응표의 페이지를 열고 보이는 글을 준다', async () => {
    const runner = createFakeRunner({ routes: fixtureRoutes() });
    const ctx = await runner.openContext({ agentId: 'a', signal: signal() });
    ctx.setNavigationGuard(guard);
    const raw = await ctx.perform({ kind: 'navigate', url: 'https://denied.example.test/' });
    expect(raw.status).toBe(403);
    expect(raw.error).toBeNull();
    expect(raw.html).toContain('<html');
    const page = await ctx.visibleText();
    expect(page.url).toBe('https://denied.example.test/');
    expect(page.status).toBe(403);
    expect(page.text).not.toContain('<');
    await runner.close();
  });

  it('숨긴 글과 스크립트는 보이는 글에 넣지 않는다', async () => {
    const runner = createFakeRunner({
      routes: {
        'https://hidden.example.test/': {
          status: 200,
          headers: {},
          body:
            '<p>보이는 글</p><p style="display: none">숨긴 글</p><script>var x = "스크립트";</script>' +
            '<p style="color:#fff;background:#fff">흰 글씨</p>',
        },
      },
    });
    const ctx = await runner.openContext({ agentId: 'a', signal: signal() });
    const raw = await ctx.perform({ kind: 'navigate', url: 'https://hidden.example.test/' });
    expect(raw.error).toBeNull();
    const { text } = await ctx.visibleText();
    expect(text).toContain('보이는 글');
    expect(text).not.toContain('숨긴 글');
    expect(text).not.toContain('스크립트');
    expect(text).not.toContain('흰 글씨');
  });

  it('검사에 걸린 주소와 넘겨진 로그인 주소는 끊는다', async () => {
    const runner = createFakeRunner({ routes: fixtureRoutes() });
    const ctx = await runner.openContext({ agentId: 'a', signal: signal() });
    ctx.setNavigationGuard(guard);
    const raw = await ctx.perform({ kind: 'navigate', url: 'https://wall.example.test/reserve' });
    expect(raw.blockedNavigations).toEqual(['https://wall.example.test/login']);
    expect(raw.error).not.toBeNull();
    expect(raw.url).toBe('about:blank');
    expect(runner.requests.map((r) => r.outcome)).toEqual(['aborted']);
  });

  it('대응표에 없는 주소는 끊는다. 바깥으로 나가지 않는다', async () => {
    const runner = createFakeRunner({ routes: fixtureRoutes() });
    const ctx = await runner.openContext({ agentId: 'a', signal: signal() });
    const raw = await ctx.perform({ kind: 'navigate', url: 'https://unknown.example.test/' });
    expect(raw.error).not.toBeNull();
    expect(runner.requests.every((r) => r.outcome !== 'continued')).toBe(true);
  });

  it('signal을 끊으면 닫힌다', async () => {
    const runner = createFakeRunner({ routes: fixtureRoutes() });
    const controller = new AbortController();
    const ctx = await runner.openContext({ agentId: 'a', signal: controller.signal });
    controller.abort();
    await expect(ctx.visibleText()).rejects.toThrow('닫혔습니다');
    await expect(ctx.thumbnail()).rejects.toThrow('닫혔습니다');
  });

  it('문맥마다 따로다. 연 문맥을 센다', async () => {
    const runner = createFakeRunner({ routes: fixtureRoutes() });
    const a = await runner.openContext({ agentId: 'a', signal: signal() });
    const b = await runner.openContext({ agentId: 'b', signal: signal() });
    await a.perform({ kind: 'navigate', url: 'https://map.example.test/' });
    expect((await b.visibleText()).url).toBe('about:blank');
    expect(runner.openCount()).toBe(2);
    await a.close();
    expect(runner.openCount()).toBe(1);
  });

  it('thumbnail()은 JPEG 모양의 바이트를 준다', async () => {
    const runner = createFakeRunner({ routes: fixtureRoutes() });
    const ctx = await runner.openContext({ agentId: 'a', signal: signal() });
    const shot = await ctx.thumbnail();
    expect([shot[0], shot[1]]).toEqual([0xff, 0xd8]);
    expect([shot[shot.length - 2], shot[shot.length - 1]]).toEqual([0xff, 0xd9]);
  });
});
