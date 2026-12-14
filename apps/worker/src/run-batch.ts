// 일정 전체 알아보기(05의 4-5절). 장소마다 AI 하나를 붙여 풀에서 동시에 돌린다.
// 속도 제한기와 막힌 호스트 목록은 프로세스에 하나다(sharedRateLimiter). AI마다 브라우저 문맥은 따로 연다.
// 한 AI가 실패해도 다른 AI는 계속한다. 모두 끝나면 batch-done.
import { randomUUID } from 'node:crypto';
import type {
  AgentInfo,
  AgentState,
  EndReason,
  GradeOptions,
  LookupRequest,
  LookupResult,
  LookupTask,
  RunLog,
  StreamEvent,
} from '@needed/lookup';
import type { AgentPool } from './agent/pool';
import type { BrowserRunner } from './browser/runner';
import type { ClaudeClient } from './claude/client';
import { createRateLimiter, type RateLimiter } from './guard/rate-limit';
import { createRunLog, writeRunLog } from './log/run-log';
import { resolveTasks, runLookup, type PreTask } from './run-lookup';
import { kstIso } from './time';

export interface BatchInput {
  spaceId: string;
  items: LookupRequest[];
  /** 없으면 새로 만든다 */
  batchId?: string;
}

export interface BatchContext {
  /** 서버에 하나 */
  pool: AgentPool;
  runner: BrowserRunner;
  /** 없으면 프로세스에 하나인 것 */
  limiter?: RateLimiter;
  /** AI마다 Claude 경계 하나 */
  clientFor: (request: LookupRequest, agentId: string) => ClaudeClient;
  emit: (event: StreamEvent) => void;
  /** 끊기면 모든 AI를 멈춘다(전체 멈추기, 연결 끊김) */
  signal: AbortSignal;
  /** AI 상태가 바뀔 때마다. 여행 묶음 저장소에 넣는 데 쓴다 */
  onAgent?: (info: AgentInfo) => void;
  /** 짧은 보관. fresh가 아닐 때만 부른다 */
  findCached?: (request: LookupRequest, tasks: LookupTask[]) => LookupResult | null;
  /** 결과를 보내기 전에(충돌 찾기, 보관 넣기) */
  finalize?: (result: LookupResult) => LookupResult | Promise<LookupResult>;
  saveShot?: (agentId: string, jpeg: Uint8Array) => Promise<string | null> | string | null;
  writeLog?: (log: RunLog) => void;
  gradeOptions?: GradeOptions;
  preTasks?: PreTask[];
  /** 카카오모빌리티 차 길찾기(runLookup에 넘긴다) */
  kakao?: { key: string | undefined; fetch?: typeof globalThis.fetch };
  now?: () => Date;
  timeLimitMs?: number;
  maxActions?: number;
  /** 번호 만들기. 없으면 UUID */
  newId?: () => string;
}

export interface BatchOutcome {
  batchId: string;
  agents: AgentInfo[];
  done: number;
  failed: number;
  stopped: number;
}

let shared: RateLimiter | null = null;

/** 프로세스에 하나인 속도 제한기. 모든 AI, 모든 요청이 같이 쓴다(X14) */
export function sharedRateLimiter(): RateLimiter {
  shared ??= createRateLimiter();
  return shared;
}

/** 끝난 이유 → AI 상태 */
export function stateFor(endedBy: EndReason): AgentState {
  if (endedBy === 'cancelled') return 'stopped';
  if (endedBy === 'error' || endedBy === 'refused') return 'failed';
  return 'done';
}

export async function runBatch(batch: BatchInput, ctx: BatchContext): Promise<BatchOutcome> {
  const newId = ctx.newId ?? randomUUID;
  const now = ctx.now ?? (() => new Date());
  const limiter = ctx.limiter ?? sharedRateLimiter();
  const writeLog = ctx.writeLog ?? ((log: RunLog) => void writeRunLog(log));
  const batchId = batch.batchId ?? newId();
  const counts = { done: 0, failed: 0, stopped: 0 };

  const items = batch.items.map((request) => {
    const info: AgentInfo = {
      agentId: newId(),
      batchId,
      placeName: request.place.name,
      placeId: request.placeId,
      state: 'queued',
      startedAt: null,
      finishedAt: null,
    };
    return { request, tasks: resolveTasks(request), info };
  });

  const setState = (info: AgentInfo, state: AgentState) => {
    info.state = state;
    if (state === 'running') info.startedAt = kstIso(now());
    if (state === 'done' || state === 'stopped' || state === 'failed') info.finishedAt = kstIso(now());
    if (state === 'done' || state === 'stopped' || state === 'failed') counts[state] += 1;
    ctx.onAgent?.({ ...info });
    ctx.emit({ type: 'agent', agentId: info.agentId, placeName: info.placeName, state });
  };

  // 짧은 보관에 있으면 바로 끝낸다. 나머지는 모두 줄을 선다
  const queued: typeof items = [];
  for (const item of items) {
    const cached = item.request.fresh ? null : (ctx.findCached?.(item.request, item.tasks) ?? null);
    if (cached) {
      ctx.emit({ type: 'result', agentId: item.info.agentId, result: { ...cached, fromCache: true } });
      setState(item.info, 'done');
    } else {
      queued.push(item);
      setState(item.info, 'queued');
    }
  }

  await Promise.all(
    queued.map(async ({ request, tasks, info }) => {
      const lookupId = newId();
      // 기록은 줄 설 때 만든다. 그래야 줄 선 시간이 queuedMs에 들어간다
      const log = createRunLog({ request, spaceId: batch.spaceId, batchId, agentId: info.agentId, now, tasks, lookupId });
      let logged = false;
      const outcome = await ctx.pool.submit({
        agentId: info.agentId,
        signal: ctx.signal,
        run: async (signal) => {
          setState(info, 'running');
          const client = ctx.clientFor(request, info.agentId);
          const { result } = await runLookup(request, {
            runner: ctx.runner,
            limiter,
            client,
            spaceId: batch.spaceId,
            batchId,
            agentId: info.agentId,
            lookupId,
            emit: ctx.emit,
            signal,
            saveShot: ctx.saveShot,
            log,
            writeLog,
            gradeOptions: ctx.gradeOptions,
            preTasks: ctx.preTasks,
            kakao: ctx.kakao,
            now,
            timeLimitMs: ctx.timeLimitMs,
            maxActions: ctx.maxActions,
          });
          logged = true;
          return ctx.finalize ? await ctx.finalize(result) : result;
        },
      });

      switch (outcome.kind) {
        case 'done':
          ctx.emit({ type: 'result', agentId: info.agentId, result: outcome.value });
          setState(info, stateFor(outcome.value.endedBy));
          return;
        case 'stopped':
          safeWrite(writeLog, log.finish('cancelled'));
          setState(info, 'stopped');
          return;
        case 'failed':
          // runLookup 밖(Claude 경계 만들기, finalize)에서 난 오류. 기록이 아직 없으면 남긴다
          if (!logged) safeWrite(writeLog, log.finish('error'));
          ctx.emit({ type: 'error', agentId: info.agentId, code: 'internal', message: '이 장소를 알아보다 오류가 났습니다' });
          setState(info, 'failed');
          return;
      }
    }),
  );

  ctx.emit({ type: 'batch-done', ...counts });
  return { batchId, agents: items.map((i) => ({ ...i.info })), ...counts };
}

function safeWrite(write: (log: RunLog) => void, log: RunLog) {
  try {
    write(log);
  } catch {
    // 기록을 못 써도 계속한다
  }
}
