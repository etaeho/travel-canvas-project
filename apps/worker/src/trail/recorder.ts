// 걸음 기록기(05의 4-6절 1~3단계). 동작 하나를 처리할 때마다 걸음(TrailStep) 하나를 만든다.
// 허용되어 실행된 동작이면 작은 사진을 찍어 saveShot에 넘긴다. 저장은 여기서 하지 않는다(SpaceStore가 한다).
// 걸음에는 검색어 말고는 입력 글자를 남기지 않는다. 쿠키, 머리글, 페이지 글도 남기지 않는다.
import type { TrailStep } from '@needed/lookup';
import type { BrowserToolUse } from '../browser/actions';
import type { ExecResult } from '../browser/executor';
import type { BrowserContextHandle } from '../browser/runner';
import { siteLabel } from '../agent/site-labels';
import { kstIso } from '../time';
import { stepLabel } from './step-label';

export interface TrailRecorderOptions {
  agentId: string;
  /** 작은 사진을 찍을 문맥 */
  context: Pick<BrowserContextHandle, 'thumbnail'>;
  /** 사진을 맡기고 번호를 받는다. 맡기지 못하면 null */
  saveShot: (agentId: string, jpeg: Uint8Array) => Promise<string | null> | string | null;
  /** 걸음을 만들자마자 넘긴다(지켜보기) */
  emit: (step: TrailStep) => void;
  now?: () => Date;
}

export interface TrailRecorder {
  record(action: BrowserToolUse, result: ExecResult): Promise<TrailStep>;
  /** 지금까지 만든 걸음. seq 차례 */
  steps(): TrailStep[];
}

function hostOf(url: string | null): string | null {
  if (url === null) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.hostname : null;
  } catch {
    return null;
  }
}

export function createTrailRecorder(options: TrailRecorderOptions): TrailRecorder {
  const now = options.now ?? (() => new Date());
  const made: TrailStep[] = [];
  let seq = 0;

  async function shot(): Promise<string | null> {
    try {
      const jpeg = await options.context.thumbnail();
      return (await options.saveShot(options.agentId, jpeg)) ?? null;
    } catch {
      return null;
    }
  }

  return {
    async record(action, result) {
      // 부른 차례대로 번호를 매긴다. 사진을 찍는 사이 다른 걸음이 끼어도 빈틈이 없다
      seq += 1;
      const mySeq = seq;
      const at = kstIso(now());
      const done = result.outcome === 'done';
      const host = hostOf(result.url);
      const step: TrailStep = {
        agentId: options.agentId,
        seq: mySeq,
        at,
        action: action.name,
        label: stepLabel(action, result),
        url: host === null ? null : result.url,
        siteLabel: host === null ? null : siteLabel(host),
        outcome: result.outcome,
        ...(done && action.name === 'type' && result.typedQuery !== undefined ? { typedQuery: result.typedQuery } : {}),
        shotId: done ? await shot() : null,
      };
      made.push(step);
      options.emit(step);
      return step;
    },

    steps() {
      return [...made].sort((a, b) => a.seq - b.seq);
    },
  };
}
