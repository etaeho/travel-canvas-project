// ask_user 시험(06의 BT12 완료 확인 ②~⑤, 05의 BC10).
import type { ElicitResult } from '@modelcontextprotocol/sdk/types.js';
import { afterEach, describe, expect, it } from 'vitest';
import { loginAsHuman } from '../actions/helpers';
import { openSpace, sc, startMcp, textOf, type ElicitAnswer, type McpHarness } from '../server/helpers';

const SHOP = 'https://shop.example.test';

let h: McpHarness | null = null;
afterEach(async () => {
  await h?.dispose();
  h = null;
});

async function askWith(answer: ElicitAnswer, kind = 'final-step', askTimeoutMs?: number) {
  h = await startMcp({ elicit: answer, ...(askTimeoutMs ? { deps: { askTimeoutMs } } : {}) });
  const id = await openSpace(h, { name: '예약', url: `${SHOP}/` });
  const result = await h.call('ask_user', { space: id, kind, message: "'예약' 창에서 [예약 확정]을 직접 눌러 주세요." });
  return { id, result };
}

describe('elicitation을 받는 클라이언트', () => {
  it('② 요청이 오고, 스키마 칸은 done(boolean) 하나뿐이다', async () => {
    const { result } = await askWith(() => ({ action: 'accept', content: { done: true } }));
    expect(h!.elicitations).toHaveLength(1);
    const request = h!.elicitations[0]!;
    expect(request.message).toContain('[예약 확정]');
    expect(request.message).toContain("'예약'");
    const schema = request.requestedSchema as { type: string; properties: Record<string, { type: string; title?: string }>; required?: string[] };
    expect(schema.type).toBe('object');
    expect(Object.keys(schema.properties)).toEqual(['done']);
    expect(schema.properties.done).toMatchObject({ type: 'boolean', title: '창에서 마쳤습니다' });
    expect(sc(result)).toMatchObject({ status: 'ok', data: { answer: 'done', kind: 'final-step' }, url: `${SHOP}/` });
    expect(result.isError).toBeFalsy();
  });

  const cases: [string, ElicitResult, string][] = [
    ['accept+true', { action: 'accept', content: { done: true } }, 'done'],
    ['accept+false', { action: 'accept', content: { done: false } }, 'declined'],
    ['decline', { action: 'decline' }, 'declined'],
    ['cancel', { action: 'cancel' }, 'cancel'],
  ];
  for (const [name, answer, expected] of cases) {
    it(`② 답 ${name} → ${expected}`, async () => {
      const { result } = await askWith(() => answer);
      expect(sc(result).data?.answer).toBe(expected);
      expect(textOf(result)).toContain(`답: ${expected}`);
    });
  }

  it('② 시간 안에 답이 없으면 no-answer', async () => {
    const { result } = await askWith(() => new Promise<ElicitResult>(() => {}), 'confirm', 300);
    expect(sc(result)).toMatchObject({ status: 'ok', data: { answer: 'no-answer' } });
  });

  it('③ 로그인 종류: 사람이 로그인하고 done → loggedIn: true', async () => {
    h = await startMcp({
      elicit: async () => {
        // 사람이 창에서 로그인한다(시험 코드가 사람 대신)
        await loginAsHuman(h!.needed.manager.getSpace('s1')!.page);
        return { action: 'accept', content: { done: true } };
      },
    });
    const id = await openSpace(h, { name: '로그인' });
    expect(id).toBe('s1');
    const opened = await h.call('navigate', { space: id, url: `${SHOP}/reserve` });
    expect(sc(opened)).toMatchObject({ status: 'needs_user', reason: 'login-needed' });
    const result = await h.call('ask_user', { space: id, kind: 'login', message: "'로그인' 창에서 로그인해 주세요." });
    expect(sc(result)).toMatchObject({ status: 'ok', data: { answer: 'done', loggedIn: true }, url: `${SHOP}/reserve` });
    expect(JSON.stringify(result)).not.toContain('PW-7f3a9c');
  });

  it('③ 로그인하지 않고 done이면 loggedIn: false', async () => {
    h = await startMcp({ elicit: () => ({ action: 'accept', content: { done: true } }) });
    const id = await openSpace(h, { name: '로그인', url: `${SHOP}/login` });
    const result = await h.call('ask_user', { space: id, kind: 'login', message: '로그인해 주세요.' });
    expect(sc(result)).toMatchObject({ status: 'ok', data: { answer: 'done', loggedIn: false } });
  });

  it('옛 모양의 기능 알림(elicitation: {})도 받는 것으로 본다', async () => {
    h = await startMcp({ elicit: () => ({ action: 'accept', content: { done: true } }), elicitCapability: {} });
    const id = await openSpace(h, { name: '옛' });
    const result = await h.call('ask_user', { space: id, kind: 'confirm', message: '확인해 주세요.' });
    expect(sc(result).data?.answer).toBe('done');
    expect(h.elicitations).toHaveLength(1);
  });

  it('답을 기다리는 동안 그 공간에서 AI 동작을 하지 않는다. 다른 공간은 된다', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    h = await startMcp({
      elicit: async () => {
        await gate;
        return { action: 'accept', content: { done: true } };
      },
    });
    const a = await openSpace(h, { name: '묻는 창', url: `${SHOP}/` });
    const b = await openSpace(h, { name: '다른 창' });
    const asking = h.call('ask_user', { space: a, kind: 'confirm', message: '확인해 주세요.' });
    while (h.elicitations.length === 0) await new Promise((r) => setTimeout(r, 10));
    const busy = await h.call('navigate', { space: a, url: `${SHOP}/my/bookings` });
    expect(sc(busy)).toMatchObject({ status: 'needs_user', reason: 'waiting-for-user' });
    expect(h.requests.filter((r) => r.url === `${SHOP}/my/bookings`)).toHaveLength(0);
    expect(sc(await h.call('navigate', { space: b, url: `${SHOP}/` }))).toMatchObject({ status: 'ok' });
    release();
    expect(sc(await asking).data?.answer).toBe('done');
  });

  it('창이 닫혀 있으면 묻지 않고 window-closed', async () => {
    h = await startMcp({ elicit: () => ({ action: 'accept', content: { done: true } }) });
    const id = await openSpace(h, { name: '닫힌 창' });
    await h.needed.manager.getSpace(id)!.page.close();
    const result = await h.call('ask_user', { space: id, kind: 'confirm', message: '확인' });
    expect(sc(result)).toMatchObject({ status: 'error', reason: 'window-closed' });
    expect(h.elicitations).toHaveLength(0);
  });

  it('묻는 메시지는 기록에 남지 않는다', async () => {
    await askWith(() => ({ action: 'accept', content: { done: true } }));
    const lines = h!.logLines();
    expect(lines.at(-1)).toMatchObject({ tool: 'ask_user', status: 'ok' });
    expect(JSON.stringify(lines)).not.toContain('예약 확정');
  });
});

describe('elicitation을 받지 않는 클라이언트', () => {
  it('④ needs_user, waiting-for-user, say에 공간 이름', async () => {
    h = await startMcp();
    const id = await openSpace(h, { name: '식당' });
    const result = await h.call('ask_user', { space: id, kind: 'final-step', message: "'식당' 창에서 [예약 확정]을 직접 눌러 주세요." });
    expect(sc(result)).toMatchObject({ status: 'needs_user', reason: 'waiting-for-user', data: { answer: null } });
    expect(sc(result).say).toMatch(/^사용자 확인 대기: .*'식당' 창.*마치면 알려 주세요\.$/);
    expect(result.isError).toBeFalsy();
  });

  it('로그인 종류도 같다', async () => {
    h = await startMcp();
    const id = await openSpace(h, { name: '가게' });
    const result = await h.call('ask_user', { space: id, kind: 'login', message: '로그인해 주세요.' });
    expect(sc(result)).toMatchObject({
      status: 'needs_user',
      reason: 'waiting-for-user',
      say: "사용자 확인 대기: '가게' 창에서 로그인해 주세요. 마치면 알려 주세요.",
    });
  });
});

describe('도구 목록', () => {
  it('⑤ 도구 11개, ask_user의 입력은 space·kind·message', async () => {
    h = await startMcp();
    const { tools } = await h.client.listTools();
    expect(tools).toHaveLength(11);
    const ask = tools.find((t) => t.name === 'ask_user')!;
    expect(ask.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false });
    const props = ask.inputSchema.properties as Record<string, Record<string, unknown>>;
    expect(Object.keys(props).sort()).toEqual(['kind', 'message', 'space']);
    expect(props.kind?.enum).toEqual(['login', 'final-step', 'confirm']);
    expect(props.message?.maxLength).toBe(300);
  });
});
