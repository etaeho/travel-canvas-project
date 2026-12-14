// 알아보기 한 번의 기록(RunLog). 04의 10절.
// 비용이 많아도 멈추지 않는다(D8). 여기서는 모으고 쓰기만 한다.
// 요청 머리글, 쿠키, 입력 글자 전체는 기록하지 않는다. 주소는 호스트만 남긴다.

import { randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { EndReason, LookupRequest, LookupTask, RunLog } from '@needed/lookup';
import type { Usage } from '../claude/client';
import { kstIso } from '../time';
import { PRICES, type ModelPrice } from './prices';

/** 호출 한 번의 토큰과 답한 모델 */
export interface UsageEntry {
  model: string;
  usage: Usage;
}

export interface RunLogOptions {
  request: LookupRequest;
  spaceId: string;
  batchId: string;
  agentId: string;
  now?: () => Date;
  /** 맡은 일. 없으면 빈 목록 */
  tasks?: LookupTask[];
  /** 없으면 새로 만든다 */
  lookupId?: string;
  /** 없으면 PRICES */
  prices?: Readonly<Record<string, ModelPrice>>;
}

export interface RunLogBuilder {
  /** Claude 응답 하나. model은 실제로 답한 모델 이름이다 */
  addUsage(usage: Usage, model: string, stopReason?: string | null): void;
  addAction(): void;
  addDenied(action: string, reason: string): void;
  addPage(url: string): void;
  addBlocked(host: string): void;
  setDroppedFindings(count: number): void;
  /** 줄 서기가 끝나고 일을 시작한 때 */
  markRunning(): void;
  finish(endedBy: EndReason): RunLog;
}

/** 토큰 수 × 단가. 모르는 모델이나 모르는 단가가 하나라도 걸리면 null */
export function costUsd(entries: readonly UsageEntry[], prices: Readonly<Record<string, ModelPrice>>): number | null {
  let total = 0;
  for (const { model, usage } of entries) {
    const price = prices[model];
    if (!price) return null;
    const parts: [number | null | undefined, number | null][] = [
      [usage.input_tokens, price.inputPerMTok],
      [usage.output_tokens, price.outputPerMTok],
      [usage.cache_read_input_tokens, price.cacheReadPerMTok],
      [usage.cache_creation_input_tokens, price.cacheWritePerMTok],
    ];
    for (const [tokens, perMTok] of parts) {
      if (!tokens) continue;
      if (perMTok === null) return null;
      total += (tokens * perMTok) / 1_000_000;
    }
  }
  return total;
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname || null;
  } catch {
    return null;
  }
}

export function createRunLog(opts: RunLogOptions): RunLogBuilder {
  const now = opts.now ?? (() => new Date());
  const prices = opts.prices ?? PRICES;
  const createdAt = now();
  let runningAt: Date | null = null;
  const usages: UsageEntry[] = [];
  const models: string[] = [];
  let refusals = 0;
  let actions = 0;
  const denied: { action: string; reason: string }[] = [];
  const pagesByHost: Record<string, number> = {};
  const blocked = new Set<string>();
  let dropped = 0;

  return {
    addUsage(usage, model, stopReason) {
      usages.push({ model, usage });
      if (!models.includes(model)) models.push(model);
      if (stopReason === 'refusal') refusals += 1;
    },
    addAction() {
      actions += 1;
    },
    addDenied(action, reason) {
      denied.push({ action, reason });
    },
    addPage(url) {
      const host = hostOf(url);
      if (host) pagesByHost[host] = (pagesByHost[host] ?? 0) + 1;
    },
    addBlocked(host) {
      blocked.add(host);
    },
    setDroppedFindings(count) {
      dropped = count;
    },
    markRunning() {
      if (!runningAt) runningAt = now();
    },
    finish(endedBy) {
      const finishedAt = now();
      // 일을 시작하지 못하고 끝났으면 기다린 시간만 남는다
      const startedAt = runningAt ?? finishedAt;
      return {
        lookupId: opts.lookupId ?? randomUUID(),
        spaceId: opts.spaceId,
        batchId: opts.batchId,
        agentId: opts.agentId,
        queuedMs: startedAt.getTime() - createdAt.getTime(),
        placeId: opts.request.placeId,
        placeName: opts.request.place.name,
        tasks: [...(opts.tasks ?? [])],
        startedAt: kstIso(startedAt),
        finishedAt: kstIso(finishedAt),
        durationMs: finishedAt.getTime() - startedAt.getTime(),
        endedBy,
        claude: {
          calls: usages.length,
          inputTokens: usages.reduce((n, u) => n + u.usage.input_tokens, 0),
          outputTokens: usages.reduce((n, u) => n + u.usage.output_tokens, 0),
          models: [...models],
          refusals,
        },
        costUsd: costUsd(usages, prices),
        browser: { actions, denied: denied.map((d) => ({ ...d })), pagesByHost: { ...pagesByHost } },
        blockedHosts: [...blocked],
        droppedFindings: dropped,
        fromCache: false,
      };
    },
  };
}

/** 기록 폴더. LOOKUP_LOG_DIR가 없으면 apps/worker/.logs/ */
export function defaultLogDir(): string {
  const fromEnv = process.env.LOOKUP_LOG_DIR?.trim();
  if (fromEnv) return fromEnv;
  return fileURLToPath(new URL('../../.logs', import.meta.url));
}

/** 환경 변수 중 비밀값으로 보이는 것. 기록에 섞이면 지운다 */
function secretValues(): string[] {
  return Object.entries(process.env)
    .filter(([name, value]) => /KEY|TOKEN|SECRET|PASSWORD|INVITE|COOKIE/i.test(name) && value && value.length >= 6)
    .map(([, value]) => value as string);
}

/** 한 줄로 바꾼다. 비밀값이 섞여 있으면 [지움]으로 바꾼다 */
function toLine(log: RunLog): string {
  let line = JSON.stringify(log);
  for (const secret of secretValues()) {
    const escaped = JSON.stringify(secret).slice(1, -1);
    line = line.split(escaped).join('[지움]');
  }
  return line;
}

/** JSON Lines로 한 줄을 덧붙인다. 파일은 한국 날짜별(runs-YYYY-MM-DD.jsonl). 쓴 파일 경로를 돌려준다 */
export function writeRunLog(log: RunLog, dir: string = defaultLogDir()): string {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `runs-${log.finishedAt.slice(0, 10)}.jsonl`);
  appendFileSync(file, `${toLine(log)}\n`, 'utf8');
  return file;
}
