// AI 풀(05의 4-5절 3·6·7단계). 서버에 하나만 만든다.
// 동시에 도는 AI 수를 서버 전체에서 센다. 다른 사용자의 요청과 같이 센다. 넘으면 줄을 세운다.
// 줄에는 제한 시간이 없다. 사용자가 멈출 수 있다.

/** 동시에 도는 AI 수 기본값(05의 9절) */
export const DEFAULT_MAX_AGENTS = 5;

export interface PoolJob<T> {
  agentId: string;
  /** 자리가 나면 부른다. 신호는 이 AI만 멈추기와 묶음 전체 멈추기 둘 다로 끊긴다 */
  run: (signal: AbortSignal) => Promise<T>;
  /** 이 신호가 끊기면 이 일도 끊는다(전체 멈추기, 연결 끊김) */
  signal?: AbortSignal;
}

export type PoolOutcome<T> =
  | { kind: 'done'; value: T }
  /** 자리를 얻기 전에 멈췄다 */
  | { kind: 'stopped' }
  /** run이 예외를 던졌다 */
  | { kind: 'failed'; error: unknown };

export interface AgentPool {
  readonly maxAgents: number;
  submit<T>(job: PoolJob<T>): Promise<PoolOutcome<T>>;
  /** 그 AI만 멈춘다. 모르는 번호면 false */
  stop(agentId: string): boolean;
  size(): { running: number; queued: number };
}

interface Entry {
  job: PoolJob<unknown>;
  controller: AbortController;
  started: boolean;
  resolve: (outcome: PoolOutcome<unknown>) => void;
  unlink: () => void;
}

/** LOOKUP_MAX_AGENTS. 없거나 1보다 작은 정수가 아니면 5 */
export function maxAgentsFromEnv(env: Record<string, string | undefined> = process.env): number {
  const raw = env.LOOKUP_MAX_AGENTS?.trim();
  if (!raw || !/^\d+$/.test(raw)) return DEFAULT_MAX_AGENTS;
  const n = Number.parseInt(raw, 10);
  return n >= 1 ? n : DEFAULT_MAX_AGENTS;
}

export function createAgentPool(options: { maxAgents?: number } = {}): AgentPool {
  const maxAgents = options.maxAgents ?? DEFAULT_MAX_AGENTS;
  if (!Number.isInteger(maxAgents) || maxAgents < 1) throw new Error('maxAgents는 1 이상의 정수여야 합니다');
  const queue: Entry[] = [];
  const entries = new Map<string, Entry>();
  let running = 0;

  function finish(entry: Entry, outcome: PoolOutcome<unknown>) {
    entry.unlink();
    if (entries.get(entry.job.agentId) === entry) entries.delete(entry.job.agentId);
    entry.resolve(outcome);
  }

  function pump() {
    while (running < maxAgents && queue.length > 0) {
      const entry = queue.shift() as Entry;
      if (entry.controller.signal.aborted) {
        finish(entry, { kind: 'stopped' });
        continue;
      }
      running += 1;
      entry.started = true;
      let promise: Promise<unknown>;
      try {
        promise = entry.job.run(entry.controller.signal);
      } catch (error) {
        promise = Promise.reject(error);
      }
      promise
        .then(
          (value): PoolOutcome<unknown> => ({ kind: 'done', value }),
          (error: unknown): PoolOutcome<unknown> => ({ kind: 'failed', error }),
        )
        .then((outcome) => {
          running -= 1;
          finish(entry, outcome);
          pump();
        });
    }
  }

  function stop(agentId: string): boolean {
    const entry = entries.get(agentId);
    if (!entry) return false;
    entry.controller.abort();
    if (!entry.started) {
      const at = queue.indexOf(entry);
      if (at >= 0) queue.splice(at, 1);
      finish(entry, { kind: 'stopped' });
    }
    return true;
  }

  return {
    maxAgents,

    submit<T>(job: PoolJob<T>): Promise<PoolOutcome<T>> {
      return new Promise<PoolOutcome<T>>((resolve) => {
        const controller = new AbortController();
        const onOuterAbort = () => stop(job.agentId);
        const entry: Entry = {
          job: job as PoolJob<unknown>,
          controller,
          started: false,
          resolve: resolve as (outcome: PoolOutcome<unknown>) => void,
          unlink: () => job.signal?.removeEventListener('abort', onOuterAbort),
        };
        entries.set(job.agentId, entry);
        queue.push(entry);
        if (job.signal?.aborted) {
          stop(job.agentId);
          return;
        }
        job.signal?.addEventListener('abort', onOuterAbort, { once: true });
        pump();
      });
    },

    stop,

    size() {
      return { running, queued: queue.length };
    },
  };
}
