// 프로필 잠금 시험(06의 BT07 완료 확인 ④, 04의 6절).
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { acquireProfileLock } from '../src/lock';
import { ToolError } from '../src/types';

const dirs: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'needed-lock-'));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('acquireProfileLock', () => {
  it('잠금 파일에 프로세스 번호와 시각을 쓴다', () => {
    const file = join(tempDir(), 'sub', 'profile.lock');
    const lock = acquireProfileLock(file);
    const content = JSON.parse(readFileSync(file, 'utf8'));
    expect(content.pid).toBe(process.pid);
    expect(typeof content.startedAt).toBe('string');
    lock.release();
    expect(existsSync(file)).toBe(false);
  });

  it('살아 있는 프로세스가 잡은 잠금이면 profile-in-use', () => {
    const file = join(tempDir(), 'profile.lock');
    const lock = acquireProfileLock(file);
    let error: unknown;
    try {
      acquireProfileLock(file);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ToolError);
    expect((error as ToolError).reason).toBe('profile-in-use');
    lock.release();
    acquireProfileLock(file).release();
  });

  it('죽은 프로세스 번호의 잠금은 풀고 다시 잡는다', () => {
    const file = join(tempDir(), 'profile.lock');
    writeFileSync(file, JSON.stringify({ pid: 2_147_483_000, startedAt: new Date(0).toISOString(), token: 'old' }));
    const lock = acquireProfileLock(file);
    expect(JSON.parse(readFileSync(file, 'utf8')).pid).toBe(process.pid);
    lock.release();
  });

  it('풀기를 두 번 불러도 다른 잠금을 지우지 않는다', () => {
    const file = join(tempDir(), 'profile.lock');
    const first = acquireProfileLock(file);
    first.release();
    const second = acquireProfileLock(file);
    first.release();
    expect(existsSync(file)).toBe(true);
    second.release();
  });
});
