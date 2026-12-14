// 프로필 잠금(04의 6절). 한 프로필은 한 프로세스만 쓴다.
// 브라우저를 띄우기 전에 잠금 파일을 'wx'로 만든다. 이미 있으면 그 프로세스가 살아 있는지 본다.
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { ToolError } from './types';

export interface ProfileLock {
  release(): void;
}

interface LockContent {
  pid: number;
  startedAt: string;
  token: string;
}

/** 잠금 파일을 막 만들고 아직 쓰기 전일 수 있는 시간. 이보다 새 빈 파일은 쓰는 중으로 본다 */
const WRITING_GRACE_MS = 10_000;

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // 권한이 없다는 것은 프로세스가 있다는 뜻이다
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function readLock(file: string): LockContent | null {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<LockContent>;
    if (typeof parsed.pid !== 'number' || !Number.isInteger(parsed.pid) || parsed.pid <= 0) return null;
    return { pid: parsed.pid, startedAt: String(parsed.startedAt ?? ''), token: String(parsed.token ?? '') };
  } catch {
    return null;
  }
}

/** 지금 잠금 파일을 남이 쓰는 중인가 */
function heldByOther(file: string): boolean {
  const content = readLock(file);
  if (content) return isAlive(content.pid);
  // 읽을 수 없는 파일: 방금 만들어 쓰는 중이면 쓰는 중으로, 오래됐으면 버려진 것으로 본다
  try {
    return Date.now() - statSync(file).mtimeMs < WRITING_GRACE_MS;
  } catch {
    return false;
  }
}

/**
 * 잠금을 잡는다. 살아 있는 프로세스가 잡고 있으면 ToolError('profile-in-use').
 * 죽은 프로세스의 잠금은 지우고 다시 잡는다.
 */
export function acquireProfileLock(file: string): ProfileLock {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const content: LockContent = { pid: process.pid, startedAt: new Date().toISOString(), token: randomUUID() };
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      writeFileSync(file, JSON.stringify(content), { flag: 'wx', mode: 0o600 });
      let released = false;
      return {
        release() {
          if (released) return;
          released = true;
          // 내 잠금일 때만 지운다
          if (readLock(file)?.token === content.token) {
            try {
              unlinkSync(file);
            } catch {
              // 이미 없다
            }
          }
        },
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      if (heldByOther(file)) {
        throw new ToolError(
          'profile-in-use',
          `다른 프로세스가 이 프로필을 쓰고 있습니다(${file}). 다른 --profile-dir를 주세요.`,
        );
      }
      try {
        unlinkSync(file);
      } catch {
        // 그새 누가 지웠다
      }
    }
  }
  throw new ToolError('profile-in-use', `프로필 잠금을 잡지 못했습니다(${file}).`);
}
