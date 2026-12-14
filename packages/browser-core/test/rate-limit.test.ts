import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BLOCK_COOLDOWN_MS,
  DEFAULT_DAILY_PER_HOST,
  DEFAULT_MIN_INTERVAL_MS,
  createRateLimiter,
  siteOf,
} from '../src/rate-limit';

/** 가짜 시계. sleep은 시계를 그만큼 앞으로 돌려야 풀린다 */
function fakeClock(start: number) {
  let t = start;
  const timers: { at: number; resolve: () => void }[] = [];
  const sleeps: number[] = [];
  return {
    now: () => t,
    sleep: (ms: number) =>
      new Promise<void>((resolve) => {
        sleeps.push(ms);
        timers.push({ at: t + ms, resolve });
      }),
    sleeps,
    /** 시계를 ms만큼 돌리고, 때가 된 기다림을 푼다 */
    async advance(ms: number) {
      t += ms;
      for (const timer of timers.filter((x) => x.at <= t)) {
        timers.splice(timers.indexOf(timer), 1);
        timer.resolve();
      }
      await flush();
    },
    set(ms: number) {
      t = ms;
    },
  };
}

/** 기다림 없이 바로 시계를 돌리는 sleep. 많이 부르는 시험용 */
function autoClock(start: number) {
  let t = start;
  return {
    now: () => t,
    sleep: async (ms: number) => {
      t += ms;
    },
    set(ms: number) {
      t = ms;
    },
  };
}

async function flush() {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

// 2026-12-05 10:00 한국 시간 = 01:00 UTC
const KST_MORNING = Date.UTC(2026, 11, 5, 1, 0, 0);
const HOUR = 3_600_000;

describe('기본값', () => {
  it('04의 6-3절·6-4절과 같다', () => {
    expect(DEFAULT_MIN_INTERVAL_MS).toBe(3000);
    expect(DEFAULT_DAILY_PER_HOST).toBe(200);
    expect(DEFAULT_BLOCK_COOLDOWN_MS).toBe(3_600_000);
  });
});

describe('간격', () => {
  it('① 3초 안의 두 번째 열기는 남은 시간만큼 기다린다', async () => {
    const clock = fakeClock(KST_MORNING);
    const limiter = createRateLimiter({ now: clock.now, sleep: clock.sleep });
    expect(await limiter.acquire('tour.gyeongju.go.kr.test')).toEqual({ ok: true });
    await clock.advance(1000);
    let done = false;
    const second = limiter.acquire('tour.gyeongju.go.kr.test').then((r) => {
      done = true;
      return r;
    });
    await flush();
    expect(done).toBe(false);
    expect(clock.sleeps).toEqual([2000]);
    await clock.advance(1999);
    expect(done).toBe(false);
    await clock.advance(1);
    expect(await second).toEqual({ ok: true });
  });

  it('3초가 지난 뒤면 기다리지 않는다', async () => {
    const clock = fakeClock(KST_MORNING);
    const limiter = createRateLimiter({ now: clock.now, sleep: clock.sleep });
    await limiter.acquire('a.example.test');
    await clock.advance(3000);
    expect(await limiter.acquire('a.example.test')).toEqual({ ok: true });
    expect(clock.sleeps).toEqual([]);
  });

  it('같은 호스트에 동시에 다섯 번 부르면 3초 간격으로 차례대로 풀린다(여러 AI)', async () => {
    const clock = fakeClock(KST_MORNING);
    const limiter = createRateLimiter({ now: clock.now, sleep: clock.sleep });
    const order: number[] = [];
    const all = [0, 1, 2, 3, 4].map((i) => limiter.acquire('map.example.test').then(() => order.push(i)));
    await flush();
    expect(order).toEqual([0]);
    for (let k = 1; k <= 4; k++) {
      await clock.advance(2999);
      expect(order).toHaveLength(k);
      await clock.advance(1);
      expect(order).toHaveLength(k + 1);
    }
    await Promise.all(all);
    expect(order).toEqual([0, 1, 2, 3, 4]);
  });

  it('다른 호스트는 서로 기다리지 않는다', async () => {
    const clock = fakeClock(KST_MORNING);
    const limiter = createRateLimiter({ now: clock.now, sleep: clock.sleep });
    const results = await Promise.all([
      limiter.acquire('map.example.test'),
      limiter.acquire('tour.gyeongju.go.kr.test'),
      limiter.acquire('other.test'),
    ]);
    expect(results).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    expect(clock.sleeps).toEqual([]);
  });

  it('AbortSignal로 기다리는 중에 끊을 수 있다', async () => {
    const clock = fakeClock(KST_MORNING);
    const limiter = createRateLimiter({ now: clock.now, sleep: clock.sleep, dailyPerHost: 2 });
    await limiter.acquire('a.example.test');
    const ctrl = new AbortController();
    const waiting = limiter.acquire('a.example.test', ctrl.signal);
    await flush();
    ctrl.abort();
    expect(await waiting).toEqual({ ok: false, reason: 'aborted' });
    // 끊긴 것은 하루 수에 들어가지 않는다
    expect(limiter.counts()['example.test']!.today).toBe(1);
  });

  it('이미 끊긴 신호면 바로 끝난다', async () => {
    const clock = fakeClock(KST_MORNING);
    const limiter = createRateLimiter({ now: clock.now, sleep: clock.sleep });
    const ctrl = new AbortController();
    ctrl.abort();
    expect(await limiter.acquire('a.example.test', ctrl.signal)).toEqual({ ok: false, reason: 'aborted' });
    expect(limiter.counts()['example.test']).toBeUndefined();
  });
});

describe('하루 한도', () => {
  it('② 하루 201번째는 거부', async () => {
    const clock = autoClock(KST_MORNING);
    const limiter = createRateLimiter({ now: clock.now, sleep: clock.sleep });
    for (let i = 0; i < 200; i++) {
      expect(await limiter.acquire('blog-a.example.test')).toEqual({ ok: true });
    }
    expect(await limiter.acquire('blog-a.example.test')).toEqual({ ok: false, reason: 'daily-limit' });
    expect(limiter.counts()['example.test']!.today).toBe(200);
  });

  it('④ 날짜가 바뀌면 하루 수가 0이다', async () => {
    const clock = autoClock(KST_MORNING);
    const limiter = createRateLimiter({ now: clock.now, sleep: clock.sleep, dailyPerHost: 2 });
    await limiter.acquire('a.example.test');
    await limiter.acquire('a.example.test');
    expect(await limiter.acquire('a.example.test')).toEqual({ ok: false, reason: 'daily-limit' });
    clock.set(Date.UTC(2026, 11, 6, 1, 0, 0)); // 다음 날 10:00 한국 시간
    expect(limiter.counts()['example.test']!.today).toBe(0);
    expect(await limiter.acquire('a.example.test')).toEqual({ ok: true });
  });

  it('하루의 경계는 한국 시간 자정이다', async () => {
    const clock = autoClock(Date.UTC(2026, 11, 5, 14, 59, 0)); // 23:59 한국 시간
    const limiter = createRateLimiter({ now: clock.now, sleep: clock.sleep, dailyPerHost: 1 });
    expect(await limiter.acquire('a.example.test')).toEqual({ ok: true });
    clock.set(Date.UTC(2026, 11, 5, 14, 59, 50)); // 아직 같은 날
    expect(await limiter.acquire('a.example.test')).toEqual({ ok: false, reason: 'daily-limit' });
    clock.set(Date.UTC(2026, 11, 5, 15, 0, 0)); // 00:00 한국 시간. UTC로는 아직 5일
    expect(await limiter.acquire('a.example.test')).toEqual({ ok: true });
  });

  it('한도는 호스트마다 따로다', async () => {
    const clock = autoClock(KST_MORNING);
    const limiter = createRateLimiter({ now: clock.now, sleep: clock.sleep, dailyPerHost: 1 });
    await limiter.acquire('a.example.test');
    expect(await limiter.acquire('a.example.test')).toEqual({ ok: false, reason: 'daily-limit' });
    expect(await limiter.acquire('other.test')).toEqual({ ok: true });
  });
});

describe('막힌 호스트', () => {
  it('③ 막힌 호스트는 1시간 동안 거부, 지나면 허용', async () => {
    const clock = autoClock(KST_MORNING);
    const limiter = createRateLimiter({ now: clock.now, sleep: clock.sleep });
    limiter.markBlocked('captcha.example.test', 'captcha');
    expect(limiter.isBlocked('captcha.example.test')).toBe(true);
    expect(await limiter.acquire('captcha.example.test')).toEqual({ ok: false, reason: 'blocked' });
    clock.set(KST_MORNING + HOUR - 1);
    expect(limiter.isBlocked('captcha.example.test')).toBe(true);
    clock.set(KST_MORNING + HOUR);
    expect(limiter.isBlocked('captcha.example.test')).toBe(false);
    expect(await limiter.acquire('captcha.example.test')).toEqual({ ok: true });
  });

  it('막힌 이유와 풀리는 때를 counts()에서 본다', () => {
    const clock = autoClock(KST_MORNING);
    const limiter = createRateLimiter({ now: clock.now, sleep: clock.sleep });
    limiter.markBlocked('denied.example.test', 'http-status');
    expect(limiter.counts()['example.test']).toEqual({
      today: 0,
      blocked: { reason: 'http-status', until: KST_MORNING + HOUR },
    });
  });

  it('기다리는 동안 막히면 풀려도 거부한다(한 AI가 막힌 곳은 다른 AI도 쓰지 않는다)', async () => {
    const clock = fakeClock(KST_MORNING);
    const limiter = createRateLimiter({ now: clock.now, sleep: clock.sleep });
    await limiter.acquire('map.example.test');
    const waiting = limiter.acquire('map.example.test');
    await flush();
    limiter.markBlocked('map.example.test', 'captcha');
    await clock.advance(3000);
    expect(await waiting).toEqual({ ok: false, reason: 'blocked' });
    expect(limiter.counts()['example.test']!.today).toBe(1);
  });
});

describe('호스트 묶기: 등록 도메인 기준', () => {
  it('하위 호스트를 바꿔도 같은 사이트로 센다', () => {
    expect(siteOf('blog.example.test')).toBe('example.test');
    expect(siteOf('m.blog.example.test')).toBe('example.test');
    expect(siteOf('Example.TEST.')).toBe('example.test');
    expect(siteOf('map.naver.com')).toBe('naver.com');
  });

  it('두 마디 공용 끝 이름(co.kr, go.kr 등)은 한 마디 더 붙여 묶는다', () => {
    expect(siteOf('tour.gyeongju.go.kr')).toBe('gyeongju.go.kr');
    expect(siteOf('www.shop.co.kr')).toBe('shop.co.kr');
    expect(siteOf('a.b.or.kr')).toBe('b.or.kr');
  });

  it('IP와 한 마디 이름은 그대로', () => {
    expect(siteOf('93.184.216.34')).toBe('93.184.216.34');
    expect(siteOf('[2001:db8::1]')).toBe('[2001:db8::1]');
    expect(siteOf('test')).toBe('test');
  });

  it('하위 호스트를 돌려도 간격과 한도를 피하지 못한다', async () => {
    const clock = fakeClock(KST_MORNING);
    const limiter = createRateLimiter({ now: clock.now, sleep: clock.sleep });
    await limiter.acquire('blog-a.example.test');
    let done = false;
    const second = limiter.acquire('blog-ad.example.test').then(() => (done = true));
    await flush();
    expect(done).toBe(false);
    await clock.advance(3000);
    await second;
    expect(limiter.counts()['example.test']!.today).toBe(2);
  });

  it('막힘도 사이트 전체에 걸린다', () => {
    const limiter = createRateLimiter({ now: () => KST_MORNING, sleep: async () => {} });
    limiter.markBlocked('map.example.test', 'captcha');
    expect(limiter.isBlocked('blog-a.example.test')).toBe(true);
    expect(limiter.isBlocked('other.test')).toBe(false);
  });
});

describe('06의 BT02 완료 확인 ③', () => {
  it('가짜 시계로 같은 사이트 세 번 acquire → 3초씩 기다린다', async () => {
    const clock = autoClock(KST_MORNING);
    const waits: number[] = [];
    const limiter = createRateLimiter({
      now: clock.now,
      sleep: async (ms) => {
        waits.push(ms);
        await clock.sleep(ms);
      },
    });
    const times: number[] = [];
    for (let i = 0; i < 3; i++) {
      expect(await limiter.acquire('shop.example.test')).toEqual({ ok: true });
      times.push(clock.now());
    }
    expect(waits).toEqual([3000, 3000]);
    expect(times.map((t) => t - KST_MORNING)).toEqual([0, 3000, 6000]);
  });
});
