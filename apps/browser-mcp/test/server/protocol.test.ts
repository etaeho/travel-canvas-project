// MCP 규약 시험. 메모리 전송으로 잇고, 입력 검사·출력 스키마·닫기를 본다.
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { toCallToolResult } from '../../src/outcome';
import { sc, startMcp, textOf } from './helpers';

describe('toCallToolResult', () => {
  it('첫 줄은 상태, error에만 isError, 구조 자료를 함께 준다', () => {
    const ok = toCallToolResult({ status: 'ok', space: { id: 's1', name: '가' } });
    expect(ok.isError).toBeUndefined();
    expect((ok.content[0] as { text: string }).text.split('\n')[0]).toBe('상태: ok');
    expect(ok.structuredContent).toEqual({ status: 'ok', space: { id: 's1', name: '가' } });
    const err = toCallToolResult({ status: 'error', reason: 'internal' });
    expect(err.isError).toBe(true);
    expect((err.content[0] as { text: string }).text.split('\n')[0]).toBe('상태: error (internal)');
    for (const status of ['needs_user', 'refused', 'blocked'] as const) {
      expect(toCallToolResult({ status, reason: 'final-step' }).isError).toBeUndefined();
    }
  });

  it('마지막에 모든 글과 구조 자료를 maskSecretText로 거른다', () => {
    const result = toCallToolResult(
      { status: 'ok', title: '카드 4111 1111 1111 1111', data: { deep: [{ text: '인증번호 482913' }] } },
      { body: '본문 4111-1111-1111-1111' },
    );
    const all = JSON.stringify(result);
    expect(all).not.toMatch(/4111[ -]?1111[ -]?1111[ -]?1111/);
    expect(all).not.toContain('482913');
  });

  it('사진은 가리지 않고 그대로 싣는다', () => {
    const data = Buffer.from([0xff, 0xd8, 0x41, 0x31]).toString('base64');
    const result = toCallToolResult({ status: 'ok' }, { image: { data, mimeType: 'image/jpeg' } });
    expect(result.content[1]).toEqual({ type: 'image', data, mimeType: 'image/jpeg' });
  });
});

describe('MCP 규약', () => {
  it('서버 이름, 도구 목록, 입력 검사 오류', async () => {
    const h = await startMcp();
    try {
      expect(h.client.getServerVersion()).toMatchObject({ name: 'needed-browser' });
      const bad = await h.call('read_page', { space: 's1', maxChars: 5 });
      expect(bad.isError).toBe(true);
      expect(textOf(bad)).toMatch(/Input validation error/);
      // 입력 검사에서 걸린 호출은 처리하지 않는다(기록도 없다)
      expect(h.logLines()).toEqual([]);
    } finally {
      await h.dispose();
    }
  });

  it('구조 자료가 출력 스키마에 맞는다(클라이언트가 검사한다)', async () => {
    const h = await startMcp();
    try {
      // Client.callTool은 outputSchema로 structuredContent를 검사하고, 틀리면 예외를 던진다
      const opened = await h.call('space_open', { name: '검사', url: 'https://shop.example.test/' });
      expect(sc(opened).status).toBe('ok');
      const id = sc(opened).space!.id;
      for (const [name, args] of [
        ['space_list', {}],
        ['read_page', { space: id }],
        ['screenshot', { space: id }],
        ['navigate', { space: id, url: 'http://10.0.0.1/' }],
        ['space_cleanup', { idleMinutes: 1 }],
        ['space_close', { space: id }],
      ] as const) {
        const result = await h.call(name, args);
        expect(sc(result).status, name).toMatch(/^(ok|refused|needs_user|blocked|error)$/);
      }
    } finally {
      await h.dispose();
    }
  });

  it('서버를 닫으면 브라우저를 닫고 프로필 잠금을 푼다', async () => {
    const h = await startMcp();
    await h.call('space_open', { name: '닫기' });
    expect(h.needed.manager.lockHeld()).toBe(true);
    expect(existsSync(h.config.lockFile)).toBe(true);
    await h.needed.server.close();
    await h.needed.closed;
    expect(h.needed.manager.lockHeld()).toBe(false);
    expect(existsSync(h.config.lockFile)).toBe(false);
    expect(h.needed.manager.context()).toBeNull();
    await h.dispose();
  });

  it('클라이언트가 연결을 끊어도 브라우저를 닫는다', async () => {
    const h = await startMcp();
    await h.call('space_open', { name: '끊기' });
    await h.client.close();
    await h.needed.closed;
    expect(h.needed.manager.lockHeld()).toBe(false);
    await h.dispose();
  });

  it('시작할 때 오래된 기록 파일을 지운다', async () => {
    const { mkdirSync, writeFileSync, readdirSync, mkdtempSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { tmpdir } = await import('node:os');
    const dir = mkdtempSync(join(tmpdir(), 'needed-prune-'));
    mkdirSync(join(dir, 'logs'), { recursive: true });
    writeFileSync(join(dir, 'logs', '2000-01-01.jsonl'), '{}\n');
    const h = await startMcp({ dir });
    expect(readdirSync(join(dir, 'logs'))).not.toContain('2000-01-01.jsonl');
    await h.dispose();
  });
});
