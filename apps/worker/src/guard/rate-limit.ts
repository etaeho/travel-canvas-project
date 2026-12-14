// 속도 제한과 막힌 호스트(04의 6-3절 끝, 6-4절, 05의 4-5절 4·5단계, C9).
// 프로세스에 하나만 만들어 모든 AI가 같이 쓴다. 그래서 AI가 많아도 한 사이트에 가는 빈도는 늘지 않는다.
// 호스트는 등록 도메인 기준으로 묶는다. 하위 호스트를 바꿔도 같은 사이트로 센다.
import type { BlockReason } from '@needed/lookup';

/** 같은 사이트 페이지 열기 간격(04의 6-4절) */
export const DEFAULT_MIN_INTERVAL_MS = 3000;
/** 같은 사이트 하루 페이지 수(04의 6-4절) */
export const DEFAULT_DAILY_PER_HOST = 200;
/** 막힌 사이트를 쉬게 하는 시간(04의 6-3절) */
export const DEFAULT_BLOCK_COOLDOWN_MS = 3_600_000;

/** 하루의 경계는 한국 시간 자정이다 */
const KST_OFFSET_MS = 9 * 3_600_000;
const DAY_MS = 86_400_000;

/**
 * 두 마디로 된 공용 끝 이름. 여기 있으면 한 마디를 더 붙여 사이트로 묶는다.
 * 전체 목록이 아니다. 없는 끝 이름은 마지막 두 마디로 묶는다.
 */
export const TWO_LABEL_PUBLIC_SUFFIXES: readonly string[] = [
  'co.kr', 'or.kr', 'go.kr', 'ac.kr', 'ne.kr', 're.kr', 'pe.kr', 'mil.kr',
  'es.kr', 'ms.kr', 'hs.kr', 'sc.kr', 'kg.kr',
  'co.jp', 'or.jp', 'ne.jp', 'go.jp', 'ac.jp',
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk',
  'com.au', 'net.au', 'org.au',
  'com.cn', 'com.tw', 'com.hk', 'com.sg',
];

export type AcquireResult =
  | { ok: true }
  | { ok: false; reason: 'daily-limit' | 'blocked' | 'aborted' };

export interface SiteCount {
  /** 오늘(한국 시간) 연 페이지 수 */
  today: number;
  /** 쉬는 중이면 이유와 풀리는 때 */
  blocked: { reason: BlockReason; until: number } | null;
}

export interface RateLimiterOptions {
  minIntervalMs?: number;
  dailyPerHost?: number;
  blockCooldownMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export interface RateLimiter {
  /** 페이지를 열어도 되는 때까지 기다린다. 하루 한도를 넘었거나 막힌 사이트면 거부 */
  acquire(host: string, signal?: AbortSignal): Promise<AcquireResult>;
  /** 사이트를 쉬게 한다. 다시 시도하지 않는다 */
  markBlocked(host: string, reason: BlockReason): void;
  isBlocked(host: string): boolean;
  /** 사이트(등록 도메인) → 오늘 수와 막힘 */
  counts(): Record<string, SiteCount>;
}

interface SiteState {
  day: number;
  count: number;
  /** 다음 사람이 열 수 있는 가장 이른 때 */
  nextAt: number;
  blocked: { reason: BlockReason; until: number } | null;
}

/** 호스트 → 사이트(등록 도메인) */
export function siteOf(host: string): string {
  const h = host.trim().toLowerCase().replace(/\.$/, '');
  if (h.startsWith('[') || /^\d+\.\d+\.\d+\.\d+$/.test(h)) return h;
  const labels = h.split('.');
  if (labels.length <= 2) return h;
  const lastTwo = labels.slice(-2).join('.');
  const keep = TWO_LABEL_PUBLIC_SUFFIXES.includes(lastTwo) ? 3 : 2;
  return labels.slice(-keep).join('.');
}

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function createRateLimiter(options: RateLimiterOptions = {}): RateLimiter {
  const {
    minIntervalMs = DEFAULT_MIN_INTERVAL_MS,
    dailyPerHost = DEFAULT_DAILY_PER_HOST,
    blockCooldownMs = DEFAULT_BLOCK_COOLDOWN_MS,
    now = Date.now,
    sleep = realSleep,
  } = options;

  const sites = new Map<string, SiteState>();
  const dayOf = (t: number) => Math.floor((t + KST_OFFSET_MS) / DAY_MS);

  function state(site: string): SiteState {
    let s = sites.get(site);
    if (!s) {
      s = { day: dayOf(now()), count: 0, nextAt: 0, blocked: null };
      sites.set(site, s);
    }
    return s;
  }

  function blockedNow(s: SiteState | undefined): boolean {
    if (!s?.blocked) return false;
    if (now() < s.blocked.until) return true;
    s.blocked = null;
    return false;
  }

  /** 기다리다 신호가 끊기면 false */
  function wait(ms: number, signal?: AbortSignal): Promise<boolean> {
    return new Promise<boolean>((resolve, reject) => {
      const onAbort = () => resolve(false);
      signal?.addEventListener('abort', onAbort, { once: true });
      sleep(ms).then(
        () => {
          signal?.removeEventListener('abort', onAbort);
          resolve(true);
        },
        (err: unknown) => {
          signal?.removeEventListener('abort', onAbort);
          reject(err);
        },
      );
    });
  }

  return {
    async acquire(host, signal) {
      if (signal?.aborted) return { ok: false, reason: 'aborted' };
      const site = siteOf(host);
      if (blockedNow(sites.get(site))) return { ok: false, reason: 'blocked' };

      // 자리를 먼저 잡는다. 동시에 부른 사람은 잡은 순서대로 간격을 두고 풀린다.
      const s = state(site);
      const t = now();
      const slot = Math.max(t, s.nextAt);
      const day = dayOf(slot);
      if (s.day !== day) {
        s.day = day;
        s.count = 0;
      }
      if (s.count >= dailyPerHost) return { ok: false, reason: 'daily-limit' };
      s.count += 1;
      s.nextAt = slot + minIntervalMs;

      if (slot > t) {
        const finished = await wait(slot - t, signal);
        // 끊기거나 기다리는 사이 막혔으면 열지 않는다. 잡은 자리의 간격은 그대로 둔다.
        if (!finished || signal?.aborted) {
          if (s.day === day) s.count -= 1;
          return { ok: false, reason: 'aborted' };
        }
        if (blockedNow(s)) {
          if (s.day === day) s.count -= 1;
          return { ok: false, reason: 'blocked' };
        }
      }
      return { ok: true };
    },

    markBlocked(host, reason) {
      state(siteOf(host)).blocked = { reason, until: now() + blockCooldownMs };
    },

    isBlocked(host) {
      return blockedNow(sites.get(siteOf(host)));
    },

    counts() {
      const today = dayOf(now());
      const out: Record<string, SiteCount> = {};
      for (const [site, s] of sites) {
        blockedNow(s);
        out[site] = { today: s.day === today ? s.count : 0, blocked: s.blocked ? { ...s.blocked } : null };
      }
      return out;
    },
  };
}
