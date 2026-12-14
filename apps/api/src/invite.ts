// 초대 암호 검사(04의 9절, W-F10). 암호는 환경 변수 NEEDED_INVITE_CODE로만 받는다.
// 서버 암호가 없으면 모든 요청을 거절한다. 비교는 길이와 상관없이 같은 시간이 걸린다.
// 같은 곳에서 10번 틀리면 10분 막는다. 막힌 동안은 맞는 암호도 거절한다.
import { createHash, timingSafeEqual } from 'node:crypto';

export const MAX_FAILURES = 10;
export const LOCK_MS = 10 * 60_000;

const digest = (s: string) => createHash('sha256').update(s, 'utf8').digest();

/** 머리글 값이 서버 암호와 같은가. 서버 암호가 비어 있으면 늘 거짓 */
export function checkInvite(header: string | null | undefined, code: string | null | undefined): boolean {
  const expected = code?.trim() ?? '';
  if (expected === '' || typeof header !== 'string') return false;
  // 해시를 비교해 길이가 달라도 같은 시간이 걸리게 한다
  return timingSafeEqual(digest(header), digest(expected));
}

export type InviteCheck = 'ok' | 'bad' | 'locked';

export interface InviteGuard {
  /** where: 요청이 온 곳(연결 주소) */
  check(where: string, header: string | null | undefined): InviteCheck;
}

export interface InviteGuardOptions {
  code: string | undefined;
  maxFailures?: number;
  lockMs?: number;
  now?: () => number;
}

export function createInviteGuard(options: InviteGuardOptions): InviteGuard {
  const maxFailures = options.maxFailures ?? MAX_FAILURES;
  const lockMs = options.lockMs ?? LOCK_MS;
  const now = options.now ?? Date.now;
  const failures = new Map<string, { count: number; lockedUntil: number }>();

  return {
    check(where, header) {
      const t = now();
      const state = failures.get(where);
      if (state && state.lockedUntil > t) return 'locked';
      if (state && state.lockedUntil !== 0) failures.delete(where);

      if (checkInvite(header, options.code)) {
        failures.delete(where);
        return 'ok';
      }
      // 서버 암호가 없으면 누구도 맞힐 수 없다. 세지 않는다
      if ((options.code?.trim() ?? '') === '') return 'bad';
      const next = failures.get(where) ?? { count: 0, lockedUntil: 0 };
      next.count += 1;
      if (next.count >= maxFailures) next.lockedUntil = t + lockMs;
      failures.set(where, next);
      return 'bad';
    },
  };
}
