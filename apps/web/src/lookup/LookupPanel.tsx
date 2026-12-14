// 장소 시트의 "AI가 알아보기"(05의 5절). 버튼 → (암호) → 진행 → 결과 카드.
// 서버 주소가 없으면 아무것도 보이지 않는다. 서버에 닿지 않으면 짧은 말을 보인다.
// 시트를 닫으면 요청을 끊는다. 서버는 연결 닫힘을 보고 AI를 멈춘다(03의 S8).
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { LookupRequest, LookupResult } from '@needed/lookup';
import { LookupClientError, startLookup, stopAgent } from './client';
import type { CardRow } from './format';
import { InviteDialog } from './InviteDialog';
import { clearInvite, loadInvite, saveInvite } from './invite';
import { LookupCard } from './LookupCard';
import { LookupProgress, MAX_LINES } from './LookupProgress';

/** 멈추기를 누른 뒤 서버가 이만큼 답하지 않으면 연결을 끊는다 */
const STOP_GRACE_MS = 5000;

export const MSG_UNAVAILABLE = '지금은 알아보기를 쓸 수 없습니다';
export const MSG_BAD_INVITE = '초대 암호가 맞지 않습니다';

type Phase =
  | { kind: 'idle'; message: string | null }
  | { kind: 'invite'; error: string | null; fresh: boolean }
  | { kind: 'running'; lines: string[]; deadlineAt: string | null; stopping: boolean };

/** 암호가 틀렸을 때 보일 말. 여러 번 틀려 막혔으면 서버의 말 */
export function inviteErrorText(e: LookupClientError): string {
  return e.status === 429 && e.message ? e.message : MSG_BAD_INVITE;
}

export function LookupPanel(props: {
  /** 서버 주소. null이면 버튼을 숨긴다 */
  base: string | null;
  spaceId: string;
  request: LookupRequest;
  /** 이 장소의 최근 결과(이 여행 묶음) */
  latest: LookupResult | null;
  onResult: (result: LookupResult) => void;
  below?: (row: CardRow, result: LookupResult) => ReactNode;
}) {
  const { base, spaceId, request, latest, onResult, below } = props;
  const [phase, setPhase] = useState<Phase>({ kind: 'idle', message: null });
  const [own, setOwn] = useState<LookupResult | null>(null);
  const controller = useRef<AbortController | null>(null);
  const agentId = useRef<string | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      controller.current?.abort();
    };
  }, []);

  if (base === null) return null;
  const result = own ?? latest;

  async function run(invite: string, fresh: boolean) {
    const c = new AbortController();
    controller.current = c;
    agentId.current = null;
    let accepted = false;
    let got: LookupResult | null = null;
    let failed: string | null = null;
    setPhase({ kind: 'running', lines: [], deadlineAt: null, stopping: false });
    const running = (fn: (p: Extract<Phase, { kind: 'running' }>) => Phase) =>
      setPhase((p) => (p.kind === 'running' ? fn(p) : p));
    try {
      const end = await startLookup(
        { spaceId, items: [fresh ? { ...request, fresh: true } : request] },
        {
          invite,
          base: base ?? undefined,
          signal: c.signal,
          onEvent: (e) => {
            if (!accepted) {
              accepted = true;
              saveInvite(invite);
            }
            if (e.type === 'agent') agentId.current = e.agentId;
            else if (e.type === 'started') running((p) => ({ ...p, deadlineAt: e.deadlineAt }));
            else if (e.type === 'progress') running((p) => ({ ...p, lines: [...p.lines, e.event.label].slice(-MAX_LINES) }));
            else if (e.type === 'result') {
              got = e.result;
              onResult(e.result);
            } else if (e.type === 'error') failed = e.message;
          },
        },
      );
      if (!mounted.current) return;
      if (got) {
        setOwn(got);
        setPhase({ kind: 'idle', message: null });
      } else {
        const text = end === 'aborted' ? '멈췄습니다' : end === 'closed' ? '연결이 끊겼습니다' : (failed ?? '찾은 것이 없습니다');
        setPhase({ kind: 'idle', message: text });
      }
    } catch (e) {
      if (!mounted.current) return;
      if (e instanceof LookupClientError && e.code === 'bad_invite') {
        clearInvite();
        setPhase({ kind: 'invite', error: inviteErrorText(e), fresh });
      } else {
        setPhase({ kind: 'idle', message: MSG_UNAVAILABLE });
      }
    } finally {
      if (controller.current === c) controller.current = null;
    }
  }

  const begin = (fresh: boolean) => {
    const invite = loadInvite();
    if (invite) void run(invite, fresh);
    else setPhase({ kind: 'invite', error: null, fresh });
  };

  const stop = () => {
    const c = controller.current;
    if (!c) return;
    setPhase((p) => (p.kind === 'running' ? { ...p, stopping: true } : p));
    const id = agentId.current;
    const invite = loadInvite();
    if (!id || !invite) return c.abort();
    // AI만 멈추면 서버가 그때까지 찾은 값을 결과로 보낸다(03의 S8)
    stopAgent(spaceId, id, { invite, base: base ?? undefined }).catch(() => c.abort());
    window.setTimeout(() => c.abort(), STOP_GRACE_MS);
  };

  return (
    <div className="lk-panel" data-testid="lookup-panel">
      {phase.kind === 'running' ? (
        <LookupProgress lines={phase.lines} deadlineAt={phase.deadlineAt} stopping={phase.stopping} onStop={stop} />
      ) : phase.kind === 'invite' ? (
        <InviteDialog
          error={phase.error}
          onSubmit={(invite) => void run(invite, phase.fresh)}
          onCancel={() => setPhase({ kind: 'idle', message: null })}
        />
      ) : (
        <>
          {phase.message ? (
            <p className="lk-msg" role="status" data-testid="lookup-message">
              {phase.message}
            </p>
          ) : null}
          {result ? (
            <LookupCard result={result} onRetry={() => begin(true)} below={below ? (row) => below(row, result) : undefined} />
          ) : (
            <button type="button" className="btn primary lk-start" onClick={() => begin(false)}>
              {phase.message ? '다시 알아보기' : 'AI가 알아보기'}
            </button>
          )}
        </>
      )}
    </div>
  );
}
