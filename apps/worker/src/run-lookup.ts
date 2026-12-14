// 장소 하나 알아보기(05의 4-1절 5~8단계, 11단계의 worker 몫).
// 문맥 열기 → 탐색 루프 → 근거 검사 → 결과 만들기 → 문맥 닫기 → 기록 쓰기.
// 충돌 찾기(9단계)와 짧은 보관(3·10단계), 'result'·'agent' 이벤트는 부르는 쪽(run-batch, apps/api)이 한다.
import { randomUUID } from 'node:crypto';
import {
  tasksFor,
  waitingApplies,
  type AgentReport,
  type EndReason,
  type GradeOptions,
  type LookupRequest,
  type LookupResult,
  type LookupTask,
  type PageRecord,
  type RunLog,
  type StreamEvent,
} from '@needed/lookup';
import { runAgentLoop } from './agent/loop';
import { buildFields } from './agent/report-tool';
import { siteLabel } from './agent/site-labels';
import { createExecutor, type Executor } from './browser/executor';
import type { BrowserContextHandle, BrowserRunner } from './browser/runner';
import type { ClaudeClient } from './claude/client';
import type { RateLimiter } from './guard/rate-limit';
import { createRunLog, writeRunLog, type RunLogBuilder } from './log/run-log';
import { kstIso } from './time';
import { kakaoRouteTask } from './route/kakao';
import { createTrailRecorder } from './trail/recorder';

/** 한 번 알아보기의 시간 상한(04의 7절) */
export const DEFAULT_TIME_LIMIT_MS = 180_000;
/** 한 번 알아보기의 동작 수(04의 6-4절) */
export const DEFAULT_MAX_ACTIONS = 60;

/** 사람이 읽는 할 일 이름. 보고 없이 끝나면 못 다 한 일로 notFound에 넣는다 */
const TASK_NAMES: Record<LookupTask, string> = {
  place: '장소 정보',
  route: '길찾기',
  reviews: '후기',
  booking: '예약',
};

export interface LookupContext {
  runner: BrowserRunner;
  /** 프로세스에 하나. 모든 AI가 같이 쓴다 */
  limiter: RateLimiter;
  client: ClaudeClient;
  spaceId: string;
  batchId: string;
  agentId: string;
  /** 없으면 새로 만든다 */
  lookupId?: string;
  emit: (event: StreamEvent) => void;
  /** 사용자가 멈추거나 연결이 끊기면 끊긴다 */
  signal: AbortSignal;
  /** 작은 사진을 맡긴다. 없으면 사진을 두지 않는다 */
  saveShot?: (agentId: string, jpeg: Uint8Array) => Promise<string | null> | string | null;
  /** 줄 설 때 만든 기록. 없으면 여기서 만든다(줄 선 시간 0) */
  log?: RunLogBuilder;
  /** 기록 쓰기. 없으면 writeRunLog(LOOKUP_LOG_DIR) */
  writeLog?: (log: RunLog) => void;
  gradeOptions?: GradeOptions;
  now?: () => Date;
  timeLimitMs?: number;
  maxActions?: number;
  /**
   * Claude에게 맡기기 전에 먼저 할 일(길찾기 등).
   * 끝낸 할 일과 채운 칸을 돌려준다. 끝낸 할 일은 Claude에게 맡기지 않는다.
   */
  preTasks?: PreTask[];
  /** 카카오모빌리티 차 길찾기. 있을 때만 부른다. 키는 환경 변수에서 받아 넘긴다 */
  kakao?: { key: string | undefined; fetch?: typeof globalThis.fetch };
}

export interface PreTaskResult {
  done: LookupTask[];
  fields: LookupResult['fields'];
  /** 진행 알림 말. 예: '길찾기 확인' */
  label?: string;
}

export type PreTask = (request: LookupRequest, tasks: readonly LookupTask[], signal: AbortSignal) => Promise<PreTaskResult | null>;

export interface LookupOutcome {
  result: LookupResult;
  log: RunLog;
}

/** 요청의 할 일. 없으면 종류로 정한다. 앞 장소가 없으면 길찾기는 하지 않는다 */
export function resolveTasks(request: LookupRequest): LookupTask[] {
  const tasks = request.tasks && request.tasks.length > 0 ? [...new Set(request.tasks)] : tasksFor(request.place.category, request.from !== null);
  return request.from === null ? tasks.filter((t) => t !== 'route') : tasks;
}

export async function runLookup(request: LookupRequest, ctx: LookupContext): Promise<LookupOutcome> {
  const now = ctx.now ?? (() => new Date());
  const lookupId = ctx.lookupId ?? randomUUID();
  const tasks = resolveTasks(request);
  const log =
    ctx.log ??
    createRunLog({ request, spaceId: ctx.spaceId, batchId: ctx.batchId, agentId: ctx.agentId, now, tasks, lookupId });
  log.markRunning();

  const startedAt = now().getTime();
  const timeLimit = ctx.timeLimitMs ?? DEFAULT_TIME_LIMIT_MS;
  const deadline = startedAt + timeLimit;
  ctx.emit({ type: 'started', agentId: ctx.agentId, lookupId, deadlineAt: kstIso(new Date(deadline)) });

  // 사용자 취소와 시간 상한 둘 다로 끊기는 신호. 속도 제한 기다림, 브라우저 문맥이 따른다
  const work = new AbortController();
  const onAbort = () => work.abort();
  ctx.signal.addEventListener('abort', onAbort, { once: true });
  if (ctx.signal.aborted) work.abort();
  const timer = setTimeout(() => work.abort(), timeLimit);

  let endedBy: EndReason = 'error';
  let report: AgentReport | null = null;
  let fields: LookupResult['fields'] = {};
  let context: BrowserContextHandle | null = null;
  let executor: Executor | null = null;
  const pages = new Map<string, PageRecord>();
  let claudeTasks: LookupTask[] = [...tasks];

  try {
    // 먼저 할 일(길찾기 등). 끝낸 일은 Claude에게 맡기지 않는다
    const preTasks = [...(ctx.kakao ? [kakaoRouteTask({ ...ctx.kakao, now })] : []), ...(ctx.preTasks ?? [])];
    for (const pre of preTasks) {
      const done = await pre(request, claudeTasks, work.signal);
      if (!done) continue;
      claudeTasks = claudeTasks.filter((t) => !done.done.includes(t));
      fields = { ...fields, ...done.fields };
      if (done.label) ctx.emit({ type: 'progress', event: { agentId: ctx.agentId, kind: 'task-done', label: done.label } });
    }

    if (claudeTasks.length === 0) {
      endedBy = ctx.signal.aborted ? 'cancelled' : 'reported';
      report = { findings: [], notFound: [] };
    } else {
      context = await ctx.runner.openContext({ agentId: ctx.agentId, signal: work.signal });
      executor = createExecutor({ context, limiter: ctx.limiter, pages, signal: work.signal, now });
      const recorder = createTrailRecorder({
        agentId: ctx.agentId,
        context,
        saveShot: ctx.saveShot ?? (() => null),
        emit: (step) => ctx.emit({ type: 'step', step }),
        now,
      });
      const loop = await runAgentLoop({
        client: ctx.client,
        executor,
        recorder,
        request,
        tasks: claudeTasks,
        deadline,
        maxActions: ctx.maxActions ?? DEFAULT_MAX_ACTIONS,
        emit: ctx.emit,
        signal: ctx.signal,
        log,
        agentId: ctx.agentId,
        now: () => now().getTime(),
      });
      endedBy = loop.endedBy;
      report = loop.report;
    }
  } catch {
    endedBy = ctx.signal.aborted ? 'cancelled' : 'error';
  } finally {
    clearTimeout(timer);
    ctx.signal.removeEventListener('abort', onAbort);
    if (context) await context.close().catch(() => undefined);
  }

  // 근거 검사. 상태는 서버가 매긴다
  let notFound: string[];
  if (report) {
    const built = buildFields(report, pages, request.placeId, ctx.gradeOptions);
    fields = { ...built.fields, ...fields };
    notFound = built.notFound;
    log.setDroppedFindings(built.droppedFindings);
  } else {
    // 보고 없이 끝났으면 맡긴 일을 못 다 한 일로 적는다(03의 S3)
    notFound = claudeTasks.map((t) => TASK_NAMES[t]);
  }
  if (tasks.includes('reviews') && !waitingApplies(request.place.category)) fields.waiting = 'not-applicable';

  const blockedHosts = (executor?.blockedHosts() ?? []).map(({ host, reason }) => ({ host, label: siteLabel(host), reason }));
  const runLog = log.finish(endedBy);
  try {
    (ctx.writeLog ?? ((l: RunLog) => void writeRunLog(l)))(runLog);
  } catch {
    // 기록을 못 써도 결과는 돌려준다
  }

  const result: LookupResult = {
    lookupId,
    spaceId: ctx.spaceId,
    agentId: ctx.agentId,
    request,
    tasks,
    fields,
    notFound,
    blockedHosts,
    conflicts: [],
    endedBy,
    startedAt: runLog.startedAt,
    finishedAt: runLog.finishedAt,
    durationMs: runLog.durationMs,
    fromCache: false,
  };
  return { result, log: runLog };
}
