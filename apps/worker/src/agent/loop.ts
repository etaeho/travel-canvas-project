// 탐색 루프(05의 4-2절). AI 하나가 장소 하나를 알아본다.
// Claude가 보낸 브라우저 동작을 동작 실행기에 넘기고, 결과를 돌려주고, report_findings가 오면 끝낸다.
// 멈추는 조건(03의 9절): 보고, 시간 상한, 동작 상한, 취소, 모든 출처 막힘, 거절, 글만 두 번.
import type { AgentReport, EndReason, LookupRequest, LookupTask, StreamEvent } from '@needed/lookup';
import type { BrowserToolUse } from '../browser/actions';
import type { ExecResult, Executor } from '../browser/executor';
import { notExecutedToolResult, toToolResult } from '../browser/tool-result';
import type { ClaudeClient, ContentBlock, MessageParam, TurnOutput } from '../claude/client';
import type { RunLogBuilder } from '../log/run-log';
import type { TrailRecorder } from '../trail/recorder';
import { REPORT_TOOL_NAME, parseReport, reportToolDefinition } from './report-tool';
import { systemPrompt } from './system-prompt';
import { userMessage } from './user-message';
import { blockedLabel, openingLabel } from './progress';
import { isBlogHost } from './site-labels';

/** 글로만 답했을 때 한 번 덧붙이는 말 */
export const REPORT_NUDGE =
  '할 일을 마쳤거나 더 찾을 곳이 없으면 report_findings 도구를 불러 결과를 보고하세요. 찾지 못한 것은 notFound에 적습니다.';

/** 막힌 사이트만 고른 차례가 이만큼 잇달아 나오면 모든 출처가 막힌 것으로 본다 */
const BLOCKED_TURNS_TO_STOP = 2;

export interface AgentLoopOptions {
  client: ClaudeClient;
  executor: Executor;
  recorder: TrailRecorder;
  request: LookupRequest;
  /** Claude에게 맡길 일. 카카오모빌리티로 끝낸 길찾기는 빠져 있다 */
  tasks: readonly LookupTask[];
  /** 시간 상한(밀리초 시각) */
  deadline: number;
  maxActions: number;
  emit: (event: StreamEvent) => void;
  /** 사용자가 멈추거나 연결이 끊기면 끊긴다 */
  signal: AbortSignal;
  log: RunLogBuilder;
  /** 진행 알림에 붙이는 AI 번호 */
  agentId: string;
  now?: () => number;
}

export interface AgentLoopResult {
  endedBy: EndReason;
  /** 모양 검사를 통과한 보고. 보고 없이 끝났으면 null */
  report: AgentReport | null;
}

type ToolUse = Extract<ContentBlock, { type: 'tool_use' }>;

function isToolUse(block: ContentBlock): block is ToolUse {
  return block.type === 'tool_use' && typeof block.id === 'string' && typeof block.name === 'string';
}

function hostOf(url: string | null): string | null {
  if (url === null) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.hostname.toLowerCase() : null;
  } catch {
    return null;
  }
}

/** 사이트가 막혀서 생긴 결과인가 */
function isBlockRelated(r: ExecResult): boolean {
  return r.outcome === 'blocked' || (r.outcome === 'denied' && (r.reason === 'host:blocked' || r.reason === 'rate:blocked'));
}

export async function runAgentLoop(o: AgentLoopOptions): Promise<AgentLoopResult> {
  const now = o.now ?? Date.now;
  const system = systemPrompt();
  const tools = [reportToolDefinition()];
  const messages: MessageParam[] = [{ role: 'user', content: userMessage(o.request, o.tasks) }];

  let actions = 0;
  let nudged = false;
  let blockedTurns = 0;
  let lastUrl: string | null = null;
  const seenHosts = new Set<string>();
  const blogHosts = new Set<string>();
  const announcedBlocked = new Set<string>();

  const end = (endedBy: EndReason): AgentLoopResult => ({ endedBy, report: null });
  const stopNow = (): EndReason | null => (o.signal.aborted ? 'cancelled' : now() >= o.deadline ? 'time-limit' : null);

  /** 진행 알림과 기록: 새 페이지, 새 호스트, 새로 막힌 호스트 */
  function track(r: ExecResult) {
    if (r.outcome === 'done') {
      const host = hostOf(r.url);
      if (host !== null && r.url !== lastUrl) {
        lastUrl = r.url;
        o.log.addPage(r.url as string);
      }
      if (host !== null && !seenHosts.has(host)) {
        seenHosts.add(host);
        if (isBlogHost(host)) blogHosts.add(host);
        o.emit({ type: 'progress', event: { agentId: o.agentId, kind: 'site', label: openingLabel(host, blogHosts.size), host } });
      }
    }
    for (const { host } of o.executor.blockedHosts()) {
      if (announcedBlocked.has(host)) continue;
      announcedBlocked.add(host);
      o.log.addBlocked(host);
      o.emit({ type: 'progress', event: { agentId: o.agentId, kind: 'blocked', label: blockedLabel(host), host } });
    }
  }

  /** Claude 한 차례. 취소나 시간 상한이 오면 호출도 끊는다 */
  async function callClaude(): Promise<TurnOutput | EndReason> {
    const turnCtl = new AbortController();
    const onAbort = () => turnCtl.abort();
    o.signal.addEventListener('abort', onAbort, { once: true });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      turnCtl.abort();
    }, Math.max(0, o.deadline - now()));
    try {
      return await o.client.turn({ system, messages, tools }, turnCtl.signal);
    } catch {
      return stopNow() ?? (timedOut ? 'time-limit' : 'error');
    } finally {
      clearTimeout(timer);
      o.signal.removeEventListener('abort', onAbort);
    }
  }

  for (;;) {
    const stop = stopNow();
    if (stop) return end(stop);

    const out = await callClaude();
    if (typeof out === 'string') return end(out);
    o.log.addUsage(out.usage, out.model, out.stopReason);
    // 서버 쪽 대체 모델까지 거친 뒤의 거절
    if (out.stopReason === 'refusal') return end('refused');

    const uses = out.content.filter(isToolUse);
    const reportUse = uses.find((u) => u.name === REPORT_TOOL_NAME);
    const parsed = reportUse ? parseReport(reportUse.input) : null;
    if (parsed?.ok) return { endedBy: 'reported', report: parsed.report };

    if (uses.length === 0) {
      if (nudged) return end('error');
      nudged = true;
      messages.push({ role: 'assistant', content: out.content as Record<string, unknown>[] });
      messages.push({ role: 'user', content: [{ type: 'text', text: REPORT_NUDGE }] });
      continue;
    }

    const results: Record<string, unknown>[] = [];
    let failed = false;
    let ranBrowser = false;
    let allBlocked = true;
    for (const use of uses) {
      if (use.name === REPORT_TOOL_NAME) {
        const errors = parsed && !parsed.ok ? parsed.errors.join('; ') : '';
        results.push({
          type: 'tool_result',
          tool_use_id: use.id,
          is_error: true,
          content: [{ type: 'text', text: `보고 모양이 틀렸습니다: ${errors}. 고쳐서 report_findings를 다시 부르세요.` }],
        });
        continue;
      }
      // 앞 동작이 실패하면 그 차례의 나머지는 실행하지 않는다(브라우저 도구 규칙)
      if (failed) {
        results.push({ ...notExecutedToolResult(use.id) });
        continue;
      }
      const limit = stopNow() ?? (actions >= o.maxActions ? 'action-limit' : null);
      if (limit) return end(limit);

      actions += 1;
      ranBrowser = true;
      const browserUse: BrowserToolUse = { id: use.id, name: use.name, input: use.input, toolset_name: use.toolset_name };
      const r = await o.executor.run(browserUse);
      o.log.addAction();
      if (r.outcome === 'denied' && r.reason !== null) o.log.addDenied(use.name, r.reason);
      track(r);
      await o.recorder.record(browserUse, r);
      if (r.outcome !== 'done') failed = true;
      if (!isBlockRelated(r)) allBlocked = false;
      results.push({ ...toToolResult(r) });
    }

    blockedTurns = ranBrowser && allBlocked ? blockedTurns + 1 : 0;
    if (blockedTurns >= BLOCKED_TURNS_TO_STOP) return end('all-blocked');

    messages.push({ role: 'assistant', content: out.content as Record<string, unknown>[] });
    messages.push({ role: 'user', content: results });
  }
}
