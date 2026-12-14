// 작업 기록 시험(06의 BT10 완료 확인 ①~⑤, 05의 2-4절, 04의 9절).
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWorkLog, toLogPath, type WorkLogLine } from '../../src/log/work-log';

const dirs: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'needed-log-'));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** 사용자 컴퓨터 시간대의 날짜 */
function localDay(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const NOON = new Date(2026, 11, 15, 12, 0, 0).getTime();
const DAY = 86_400_000;

const line = (over: Partial<WorkLogLine> = {}): WorkLogLine => ({
  at: new Date(NOON).toISOString(),
  space: 's1',
  tool: 'navigate',
  site: 'example.test',
  path: '/reserve',
  status: 'ok',
  reason: null,
  ms: 120,
  ...over,
});

describe('createWorkLog', () => {
  it('① 한 줄의 키가 정확히 at, space, tool, site, path, status, reason, ms', () => {
    const dir = join(tempDir(), 'logs');
    const log = createWorkLog({ dir, days: 14, now: () => NOON });
    log.write(line());
    // 타입을 우회해 다른 칸을 넣어도 남지 않는다
    log.write({ ...line({ tool: 'type' }), text: '쓴 글 SECRET-TEXT', value: 'PW-7f3a9c' } as unknown as WorkLogLine);
    const file = join(dir, `${localDay(NOON)}.jsonl`);
    const rows = readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(Object.keys(row)).toEqual(['at', 'space', 'tool', 'site', 'path', 'status', 'reason', 'ms']);
    expect(rows[0]).toEqual(line());
    expect(readFileSync(file, 'utf8')).not.toContain('SECRET-TEXT');
    expect(readFileSync(file, 'utf8')).not.toContain('PW-7f3a9c');
  });

  it('폴더 권한은 사용자만(0700)', () => {
    if (process.platform === 'win32') return;
    const dir = join(tempDir(), 'logs');
    createWorkLog({ dir, days: 14, now: () => NOON }).write(line());
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    expect(statSync(join(dir, `${localDay(NOON)}.jsonl`)).mode & 0o077).toBe(0);
  });

  it('path는 200자까지', () => {
    const dir = tempDir();
    createWorkLog({ dir, days: 14, now: () => NOON }).write(line({ path: `/${'a'.repeat(300)}` }));
    const row = JSON.parse(readFileSync(join(dir, `${localDay(NOON)}.jsonl`), 'utf8'));
    expect(row.path).toHaveLength(200);
  });

  it('③ 오래된 파일을 지운다(가짜 시계)', () => {
    const dir = tempDir();
    const names = [0, 1, 13, 14, 15, 40].map((ago) => `${localDay(NOON - ago * DAY)}.jsonl`);
    for (const name of names) writeFileSync(join(dir, name), '');
    writeFileSync(join(dir, 'note.txt'), '');
    const removed = createWorkLog({ dir, days: 14, now: () => NOON }).prune();
    expect(removed.sort()).toEqual([names[3], names[4], names[5]].sort());
    expect(readdirSync(dir).sort()).toEqual([names[0], names[1], names[2], 'note.txt'].sort());
  });

  it('④ 폴더를 못 쓰면 예외 없이 넘어가고 표준 오류에 한 줄', () => {
    const base = tempDir();
    const notDir = join(base, 'file');
    writeFileSync(notDir, '');
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const log = createWorkLog({ dir: join(notDir, 'logs'), days: 14, now: () => NOON });
    expect(() => log.write(line())).not.toThrow();
    expect(() => log.prune()).not.toThrow();
    expect(stderr).toHaveBeenCalled();
    const first = String(stderr.mock.calls[0]?.[0]);
    expect(first.endsWith('\n')).toBe(true);
    expect(first.trim().split('\n')).toHaveLength(1);
    expect(existsSync(join(notDir, 'logs'))).toBe(false);
  });

  it('⑤ write가 받는 타입에 글·값 칸이 없다', () => {
    const log = createWorkLog({ dir: tempDir(), days: 14, now: () => NOON });
    // @ts-expect-error 쓴 글은 남길 수 없다
    log.write({ ...line(), text: '쓴 글' });
    // @ts-expect-error 칸 값은 남길 수 없다
    log.write({ ...line(), value: '값' });
    // @ts-expect-error 질의 문자열은 남길 수 없다
    log.write({ ...line(), query: 'q=1' });
    expect(true).toBe(true);
  });
});

describe('toLogPath', () => {
  it('② 질의와 # 뒤를 뗀다. site는 등록 도메인', () => {
    expect(toLogPath('https://shop.example.test/reserve?name=홍길동&phone=010#top')).toEqual({ site: 'example.test', path: '/reserve' });
    expect(toLogPath('https://www.example.co.kr/a/b/?q=x')).toEqual({ site: 'example.co.kr', path: '/a/b/' });
  });

  it('주소가 아니면 null', () => {
    expect(toLogPath('not a url')).toEqual({ site: null, path: null });
    expect(toLogPath(null)).toEqual({ site: null, path: null });
    expect(toLogPath('about:blank')).toEqual({ site: null, path: null });
  });

  it('경로 속 카드 번호 모양은 가린다', () => {
    expect(toLogPath('https://shop.example.test/card/4111111111111111')?.path).not.toContain('4111');
  });
});
