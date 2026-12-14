// 일정 전체 알아보기 연결 하나를 맡는다. 진행 상태는 일정표가 들고 있어야
// 장소 시트나 AI 작업 화면을 열고 닫아도 끊기지 않는다.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { LookupRequest, LookupResult } from '@needed/lookup';
import { initBatch, reduceBatch, type BatchAction, type BatchState } from './batch';
import { LookupClientError, startLookup, stopAgent } from './client';
import { clearInvite, loadInvite, saveInvite } from './invite';

export type StartOutcome = { kind: 'ok' } | { kind: 'bad_invite'; error: LookupClientError } | { kind: 'unavailable' };

export interface BatchControl {
  /** 아직 한 번도 시작하지 않았으면 null */
  state: BatchState | null;
  running: boolean;
  start: (requests: LookupRequest[], invite: string) => Promise<StartOutcome>;
  /** 모두 멈추기: 연결을 끊는다. 서버는 모든 AI를 멈춘다 */
  stopAll: () => void;
  stopOne: (agentId: string) => void;
  /** 정리하기 뒤 받아 둔 걸음을 비운다 */
  cleared: () => void;
}

export function useBatch(opts: { base: string | null; spaceId: string; onResult: (r: LookupResult) => void }): BatchControl {
  const { base, spaceId, onResult } = opts;
  const [state, setState] = useState<BatchState | null>(null);
  const [running, setRunning] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const resultRef = useRef(onResult);
  resultRef.current = onResult;
  const apply = (a: BatchAction) => setState((s) => (s ? reduceBatch(s, a) : s));

  // 다른 여행으로 바뀌거나 화면을 떠나면 연결을 끊는다
  useEffect(() => {
    setState(null);
    return () => controller.current?.abort();
  }, [spaceId]);

  const start = useCallback(
    async (requests: LookupRequest[], invite: string): Promise<StartOutcome> => {
      controller.current?.abort();
      const c = new AbortController();
      controller.current = c;
      setState(initBatch(requests.length));
      setRunning(true);
      let accepted = false;
      try {
        const end = await startLookup(
          { spaceId, items: requests },
          {
            invite,
            base: base ?? undefined,
            signal: c.signal,
            onEvent: (e) => {
              if (!accepted) {
                accepted = true;
                saveInvite(invite);
              }
              apply(e);
              if (e.type === 'result') resultRef.current(e.result);
            },
          },
        );
        if (end === 'aborted') apply({ type: 'aborted' });
        else if (end === 'closed') apply({ type: 'closed' });
        return { kind: 'ok' };
      } catch (e) {
        setState(null);
        if (e instanceof LookupClientError && e.code === 'bad_invite') {
          clearInvite();
          return { kind: 'bad_invite', error: e };
        }
        return { kind: 'unavailable' };
      } finally {
        if (controller.current === c) {
          controller.current = null;
          setRunning(false);
        }
      }
    },
    [base, spaceId],
  );

  const stopAll = useCallback(() => controller.current?.abort(), []);
  const stopOne = useCallback(
    (agentId: string) => {
      const invite = loadInvite();
      if (!invite) return;
      stopAgent(spaceId, agentId, { invite, base: base ?? undefined }).catch(() => undefined);
    },
    [base, spaceId],
  );
  const cleared = useCallback(() => apply({ type: 'cleared' }), []);

  return { state, running, start, stopAll, stopOne, cleared };
}
