// 여러 AI 동시 실행 시험(05의 4-5절, C9, C10). 가짜 실행기, 가짜 Claude, 가짜 시계로 8곳을 돌린다.
// 끝에 진짜 Playwright 실행기와 저장 페이지로 5개를 한 번 돌려 걸린 시간과 메모리를 적는다.
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AgentState, LookupRequest, LookupResult, StreamEvent } from '@needed/lookup';
import { createAgentPool, maxAgentsFromEnv, type AgentPool } from '../../src/agent/pool';
import { runBatch, sharedRateLimiter } from '../../src/run-batch';
import { createFakeRunner } from '../../src/browser/fake-runner';
import { createPlaywrightRunner } from '../../src/browser/playwright-runner';
import type { BrowserContextHandle, BrowserRunner } from '../../src/browser/runner';
import { createFakeClient } from '../../src/claude/fake';
import type { ClaudeClient } from '../../src/claude/client';
import { createRateLimiter, type RateLimiter } from '../../src/guard/rate-limit';
import { fixtureRoutes } from '../../src/fixtures/index';
import { TOUR, navigate, readText, report, turn } from './scripts/helpers';

const SPACE = '11111111-1111-4111-8111-111111111111';
const START = Date.parse('2026-12-05T01:00:00Z');

/** 장소 이름 → 저장 페이지 */
const PLACES: [string, string][] = [
  ['대릉원', `${TOUR}/place/daereungwon`],
  ['영양숯불갈비', `${TOUR}/place/yeongyang-galbi`],
  ['동궁과 월지', `${TOUR}/place/donggung-wolji`],
  ['첨성대', `${TOUR}/place/cheomseongdae`],
  ['국립경주박물관', `${TOUR}/place/national-museum`],
  ['경주 관광 안내', `${TOUR}/`],
  ['대릉원 둘째 날', `${TOUR}/place/daereungwon`],
  ['첨성대 둘째 날', `${TOUR}/place/cheomseongdae`],
];

const request = (name: string): LookupRequest => ({
  placeId: null,
  place: { name, category: 'sight', city: '경주', address: null, lat: null, lng: null },
  date: '2026-12-05',
  from: null,
});

const pageOf = (name: string) => (PLACES.find(([n]) => n === name) as [string, string])[1];

/** 저장 페이지 하나를 열고 읽고 보고하는 대본 */
const readScript = (url: string) => [turn([navigate(url)]), turn([readText()]), turn([report([], ['후기 요지'])])];

/** 가짜 시계. 속도 제한기의 기다림을 시각 순서대로 푼다 */
function fakeClock(start = START) {
  let t = start;
  const timers: { at: number; resolve: () => void }[] = [];
  const idle = () => new Promise<void>((r) => setImmediate(r));
  return {
    now: () => t,
    sleep: (ms: number) => new Promise<void>((resolve) => timers.push({ at: t + ms, resolve })),
    async drive<T>(work: Promise<T>): Promise<T> {
      let done = false;
      void work.finally(() => (done = true)).catch(() => undefined);
      while (!done) {
        await idle();
        if (done || timers.length === 0) continue;
        timers.sort((a, b) => a.at - b.at);
        const next = timers.shift() as { at: number; resolve: () => void };
        t = Math.max(t, next.at);
        next.resolve();
      }
      return work;
    },
  };
}

/** 실행기를 감싸 열린 문맥 수의 최댓값과 페이지를 연 시각을 잰다 */
function watched(inner: BrowserRunner, now: () => number) {
  let open = 0;
  let maxOpen = 0;
  const opens: { host: string; agentId: string; at: number }[] = [];
  const runner: BrowserRunner = {
    async openContext(opts) {
      const handle = await inner.openContext(opts);
      open += 1;
      maxOpen = Math.max(maxOpen, open);
      let closed = false;
      const wrapped: BrowserContextHandle = Object.create(handle);
      wrapped.perform = async (action) => {
        if (action.kind === 'navigate') opens.push({ host: new URL(action.url).hostname, agentId: opts.agentId, at: now() });
        return handle.perform(action);
      };
      wrapped.close = async () => {
        if (!closed) {
          closed = true;
          open -= 1;
        }
        return handle.close();
      };
      return wrapped;
    },
    close: () => inner.close(),
  };
  return { runner, opens, maxOpen: () => maxOpen, open: () => open };
}

/** 취소될 때까지 답하지 않는 Claude */
const hangingClient = (): ClaudeClient => ({
  turn: (_input, signal) =>
    new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('끊김')), { once: true });
    }),
});

interface Setup {
  names?: string[];
  clientFor?: (request: LookupRequest, agentId: string) => ClaudeClient;
  onEvent?: (event: StreamEvent, pool: AgentPool, controller: AbortController) => void;
  limiter?: RateLimiter;
  findCached?: (request: LookupRequest) => LookupResult | null;
  controller?: AbortController;
}

async function setup(opts: Setup = {}) {
  const clock = fakeClock();
  const fake = createFakeRunner({ routes: fixtureRoutes() });
  const w = watched(fake, clock.now);
  const pool = createAgentPool({ maxAgents: 5 });
  const events: StreamEvent[] = [];
  const controller = opts.controller ?? new AbortController();
  let ids = 0;
  const names = opts.names ?? PLACES.map(([n]) => n);
  const work = runBatch(
    { spaceId: SPACE, items: names.map(request) },
    {
      pool,
      runner: w.runner,
      limiter: opts.limiter ?? createRateLimiter({ now: clock.now, sleep: clock.sleep }),
      clientFor: opts.clientFor ?? ((req) => createFakeClient(readScript(pageOf(req.place.name)))),
      emit: (event) => {
        events.push(event);
        opts.onEvent?.(event, pool, controller);
      },
      signal: controller.signal,
      findCached: opts.findCached ? (req) => opts.findCached?.(req) ?? null : undefined,
      writeLog: () => undefined,
      now: () => new Date(clock.now()),
      newId: () => `id-${++ids}`,
    },
  );
  const out = await clock.drive(work);
  return { out, events, pool, w, fake, controller };
}

const agentStates = (events: StreamEvent[]) => {
  const byAgent = new Map<string, AgentState[]>();
  for (const e of events) if (e.type === 'agent') byAgent.set(e.agentId, [...(byAgent.get(e.agentId) ?? []), e.state]);
  return byAgent;
};
const results = (events: StreamEvent[]) => events.flatMap((e) => (e.type === 'result' ? [e.result] : []));

describe('여러 AI 동시 실행(가짜 시계, 8곳)', () => {
  it('① 동시에 도는 AI는 5를 넘지 않는다', async () => {
    const { out, w, events } = await setup();
    expect(w.maxOpen()).toBe(5);
    expect(w.open()).toBe(0);
    expect(results(events)).toHaveLength(8);
    expect(out).toMatchObject({ done: 8, failed: 0, stopped: 0 });
    expect(events.at(-1)).toEqual({ type: 'batch-done', done: 8, failed: 0, stopped: 0 });
  });

  it('② 같은 사이트를 여는 간격은 AI 수와 상관없이 3초 이상이다(C9)', async () => {
    const { w } = await setup();
    const times = w.opens.map((o) => o.at).sort((a, b) => a - b);
    expect(times).toHaveLength(8);
    for (let i = 1; i < times.length; i++) expect((times[i] as number) - (times[i - 1] as number)).toBeGreaterThanOrEqual(3000);
  });

  it('③ 한 AI가 막힌 사이트는 다른 AI도 쓰지 않는다', async () => {
    const script = () => [
      turn([navigate('https://captcha.example.test/')]),
      turn([navigate(`${TOUR}/`)]),
      turn([report([])]),
    ];
    const { events, w, fake } = await setup({ names: ['대릉원', '첨성대'], clientFor: () => createFakeClient(script()) });
    expect(fake.requests.filter((r) => r.url.startsWith('https://captcha.example.test'))).toHaveLength(1);
    expect(w.opens.filter((o) => o.host === 'captcha.example.test')).toHaveLength(1);
    const blockedSteps = events.flatMap((e) => (e.type === 'step' && e.step.action === 'navigate' && e.step.outcome !== 'done' ? [e.step] : []));
    expect(blockedSteps.map((s) => s.label).sort()).toEqual(['막음: 막힌 사이트', '막힘: 보안 문자']);
    expect(results(events).every((r) => r.endedBy === 'reported')).toBe(true);
  });

  it('④ 한 AI가 실패해도 다른 AI는 계속한다', async () => {
    const { events, out } = await setup({
      names: ['대릉원', '첨성대', '동궁과 월지'],
      clientFor: (req) => {
        if (req.place.name === '첨성대') throw new Error('Claude 경계를 만들지 못함');
        if (req.place.name === '동궁과 월지') return { turn: async () => Promise.reject(new Error('응답 오류')) };
        return createFakeClient(readScript(pageOf(req.place.name)));
      },
    });
    const states = agentStates(events);
    expect(out).toMatchObject({ done: 1, failed: 2, stopped: 0 });
    expect([...states.values()].map((s) => s.at(-1)).sort()).toEqual(['done', 'failed', 'failed']);
    expect(events.filter((e) => e.type === 'error')).toEqual([
      { type: 'error', agentId: expect.any(String), code: 'internal', message: '이 장소를 알아보다 오류가 났습니다' },
    ]);
    expect(results(events).find((r) => r.request.place.name === '동궁과 월지')?.endedBy).toBe('error');
  });

  it('⑤ AI 하나만 멈추면 그 AI만 멈춘다', async () => {
    const hanging = new Set<string>();
    const { events, out } = await setup({
      names: ['대릉원', '첨성대', '동궁과 월지'],
      clientFor: (req, agentId) => {
        if (req.place.name !== '첨성대') return createFakeClient(readScript(pageOf(req.place.name)));
        hanging.add(agentId);
        return hangingClient();
      },
      onEvent: (e, pool) => {
        if (e.type === 'started' && hanging.has(e.agentId)) setImmediate(() => pool.stop(e.agentId));
      },
    });
    expect(out).toMatchObject({ done: 2, failed: 0, stopped: 1 });
    const stopped = results(events).find((r) => r.request.place.name === '첨성대');
    expect(stopped?.endedBy).toBe('cancelled');
    expect(agentStates(events).get(stopped?.agentId as string)).toEqual(['queued', 'running', 'stopped']);
  });

  it('⑤ 전체 멈추기: 줄 선 AI와 일하는 AI가 모두 멈춘다', async () => {
    let running = 0;
    const { events, out, w } = await setup({
      clientFor: () => hangingClient(),
      onEvent: (e, _pool, controller) => {
        if (e.type === 'started' && ++running === 5) setImmediate(() => controller.abort());
      },
    });
    expect(out).toMatchObject({ done: 0, failed: 0, stopped: 8 });
    const states = agentStates(events);
    const ends = [...states.values()];
    expect(ends.filter((s) => s.join() === 'queued,running,stopped')).toHaveLength(5);
    expect(ends.filter((s) => s.join() === 'queued,stopped')).toHaveLength(3);
    expect(results(events)).toHaveLength(5);
    expect(w.open()).toBe(0);
    expect(events.at(-1)).toEqual({ type: 'batch-done', done: 0, failed: 0, stopped: 8 });
  });

  it('⑥ agent 이벤트는 queued → running → done 차례다', async () => {
    const { events } = await setup();
    const states = agentStates(events);
    expect(states.size).toBe(8);
    for (const s of states.values()) expect(s).toEqual(['queued', 'running', 'done']);
    // 모두 먼저 줄을 선다
    expect(events.slice(0, 8).every((e) => e.type === 'agent' && e.state === 'queued')).toBe(true);
    // AI마다 running 다음에 started, 그다음 result, 그다음 done
    for (const agentId of states.keys()) {
      const mine = events.filter((e) => ('agentId' in e && e.agentId === agentId) || (e.type === 'step' && e.step.agentId === agentId));
      const order = mine.map((e) => (e.type === 'agent' ? `agent:${e.state}` : e.type));
      expect(order[0]).toBe('agent:queued');
      expect(order[1]).toBe('agent:running');
      expect(order[2]).toBe('started');
      expect(order.slice(-2)).toEqual(['result', 'agent:done']);
    }
  });

  it('짧은 보관에 있으면 AI를 돌리지 않고 바로 결과를 낸다', async () => {
    const cached = { endedBy: 'reported', fromCache: true } as LookupResult;
    const { events, out, w } = await setup({
      names: ['대릉원', '첨성대'],
      findCached: (req) => (req.place.name === '대릉원' ? cached : null),
    });
    expect(out).toMatchObject({ done: 2 });
    expect(w.opens).toHaveLength(1);
    const hit = events.find((e): e is Extract<StreamEvent, { type: 'result' }> => e.type === 'result' && e.result.fromCache);
    expect(hit).toBeDefined();
    expect(agentStates(events).get(hit?.agentId as string)).toEqual(['done']);
  });

  it('fresh면 짧은 보관을 찾지 않는다', async () => {
    let asked = 0;
    const clock = fakeClock();
    const out = await clock.drive(
      runBatch(
        { spaceId: SPACE, items: [{ ...request('대릉원'), fresh: true }] },
        {
          pool: createAgentPool({ maxAgents: 5 }),
          runner: createFakeRunner({ routes: fixtureRoutes() }),
          limiter: createRateLimiter({ now: clock.now, sleep: clock.sleep }),
          clientFor: () => createFakeClient(readScript(pageOf('대릉원'))),
          emit: () => undefined,
          signal: new AbortController().signal,
          findCached: () => {
            asked += 1;
            return null;
          },
          writeLog: () => undefined,
        },
      ),
    );
    expect(asked).toBe(0);
    expect(out.done).toBe(1);
  });
});

describe('풀과 공유 설정', () => {
  it('LOOKUP_MAX_AGENTS를 읽는다. 없거나 틀리면 5', () => {
    expect(maxAgentsFromEnv({})).toBe(5);
    expect(maxAgentsFromEnv({ LOOKUP_MAX_AGENTS: '3' })).toBe(3);
    expect(maxAgentsFromEnv({ LOOKUP_MAX_AGENTS: '0' })).toBe(5);
    expect(maxAgentsFromEnv({ LOOKUP_MAX_AGENTS: 'many' })).toBe(5);
  });

  it('속도 제한기는 프로세스에 하나다', () => {
    expect(sharedRateLimiter()).toBe(sharedRateLimiter());
  });

  it('풀은 서버 전체에서 센다: 두 묶음이 같은 풀을 쓰면 합쳐서 5를 넘지 않는다', async () => {
    const pool = createAgentPool({ maxAgents: 5 });
    let running = 0;
    let max = 0;
    const gates: (() => void)[] = [];
    const job = (i: number) =>
      pool.submit({
        agentId: `j${i}`,
        run: async () => {
          running += 1;
          max = Math.max(max, running);
          await new Promise<void>((r) => gates.push(r));
          running -= 1;
          return i;
        },
      });
    const all = Array.from({ length: 12 }, (_, i) => job(i));
    while (gates.length < 5) await new Promise((r) => setImmediate(r));
    expect(pool.size()).toEqual({ running: 5, queued: 7 });
    while (gates.length > 0 || pool.size().running > 0) {
      gates.shift()?.();
      await new Promise((r) => setImmediate(r));
    }
    const outs = await Promise.all(all);
    expect(max).toBe(5);
    expect(outs.every((o) => o.kind === 'done')).toBe(true);
  });
});

describe('진짜 Playwright 실행기로 5개 동시 실행(저장 페이지)', () => {
  it('5곳이 모두 끝난다. 걸린 시간과 메모리를 적는다', async () => {
    const inner = createPlaywrightRunner({ routes: fixtureRoutes() });
    const w = watched(inner, Date.now);
    let peakChromiumKb = 0;
    // 이 프로세스가 띄운 Chromium만 센다. 나눠 쓰는 메모리를 겹쳐 세지 않게 PSS로 잰다(리눅스)
    const sample = () => {
      try {
        const lines = execSync(`ps -eo pid=,ppid=,args=`, { encoding: 'utf8' }).split('\n');
        const procs = lines.map((l) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l)).filter((m): m is RegExpExecArray => m !== null);
        const mine = new Set<string>([String(process.pid)]);
        for (let grew = true; grew; ) {
          grew = false;
          for (const m of procs) if (mine.has(m[2] as string) && !mine.has(m[1] as string)) (mine.add(m[1] as string), (grew = true));
        }
        let kb = 0;
        for (const m of procs) {
          if (m[1] === String(process.pid) || !mine.has(m[1] as string) || !/chrom|headless_shell/i.test(m[3] as string)) continue;
          const rollup = readFileSync(`/proc/${m[1]}/smaps_rollup`, 'utf8');
          kb += Number(/^Pss:\s+(\d+)/m.exec(rollup)?.[1] ?? 0);
        }
        peakChromiumKb = Math.max(peakChromiumKb, kb);
      } catch {
        // ps나 /proc가 없으면 재지 않는다
      }
    };
    const events: StreamEvent[] = [];
    const names = PLACES.slice(0, 5).map(([n]) => n);
    const started = Date.now();
    try {
      const out = await runBatch(
        { spaceId: SPACE, items: names.map(request) },
        {
          pool: createAgentPool({ maxAgents: 5 }),
          runner: w.runner,
          limiter: createRateLimiter({ minIntervalMs: 100 }),
          clientFor: (req) => createFakeClient(readScript(pageOf(req.place.name))),
          emit: (e) => {
            events.push(e);
            if (e.type === 'step' && w.open() === 5) sample();
          },
          signal: new AbortController().signal,
          writeLog: () => undefined,
        },
      );
      const ms = Date.now() - started;
      const rssMb = Math.round(process.memoryUsage().rss / 1024 / 1024);
      console.log(
        `[WT15 실측] 5개 동시: ${ms}ms, 동시에 열린 문맥 최대 ${w.maxOpen()}개, Node RSS ${rssMb}MB, Chromium PSS 합 ${Math.round(peakChromiumKb / 1024)}MB`,
      );
      expect(out).toMatchObject({ done: 5, failed: 0, stopped: 0 });
      expect(w.maxOpen()).toBe(5);
      expect(results(events).every((r) => r.endedBy === 'reported')).toBe(true);
    } finally {
      await inner.close();
    }
  }, 60_000);
});
