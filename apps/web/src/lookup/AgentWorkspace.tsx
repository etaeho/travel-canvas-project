// AI 작업 화면(03의 S14, S15). 이 여행에서 일한 AI 목록 → 걸음 목록. 정리하기.
// 알아보는 중에도 열 수 있다. 그때는 지금 받는 걸음을 바로 붙인다(지켜보기).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AgentInfo, AgentState, TrailStep } from '@needed/lookup';
import { mergeSteps, type BatchState } from './batch';
import { LookupClientError, clearTrail, getShotBlobUrl, getSpace, getTrail } from './client';
import { InviteDialog } from './InviteDialog';
import { clearInvite, loadInvite, saveInvite } from './invite';
import { MSG_UNAVAILABLE, inviteErrorText } from './LookupPanel';
import { Shot, TrailList } from './TrailList';

const STATE_TEXT: Record<AgentState, string> = {
  queued: '기다리는 중',
  running: '일하는 중',
  done: '끝남',
  stopped: '멈췄습니다',
  failed: '끝내지 못함',
};
const BUSY: readonly AgentState[] = ['queued', 'running'];
export const MSG_BUSY = '지금 일하는 AI가 끝난 뒤 정리할 수 있습니다';
export const MSG_ASK_CLEAR = '이 여행의 AI 작업 기록과 사진을 지울까요? 결과 카드는 남습니다.';

interface AgentRow {
  agentId: string;
  placeName: string;
  state: AgentState;
}

/** 서버의 AI 목록에 지금 연결로 받은 상태를 덮는다 */
function mergeAgents(server: AgentInfo[], live: BatchState | null): AgentRow[] {
  const out = new Map<string, AgentRow>();
  for (const a of server) out.set(a.agentId, { agentId: a.agentId, placeName: a.placeName, state: a.state });
  for (const r of live?.rows ?? []) {
    const had = out.get(r.agentId);
    out.set(r.agentId, { agentId: r.agentId, placeName: r.placeName || had?.placeName || '', state: r.state });
  }
  return [...out.values()];
}

export function AgentWorkspace(props: {
  base: string;
  spaceId: string;
  /** 지금 도는 일정 전체 알아보기. 없으면 null */
  live: BatchState | null;
  onClose: () => void;
  /** 정리한 뒤 받아 둔 걸음도 비우게 알린다 */
  onCleared: () => void;
}) {
  const { base, spaceId, live, onClose, onCleared } = props;
  const ref = useRef<HTMLDialogElement>(null);
  const [invite, setInvite] = useState<string | null>(() => loadInvite());
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [agents, setAgents] = useState<AgentInfo[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [steps, setSteps] = useState<Record<string, TrailStep[]>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [zoom, setZoom] = useState<string | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const fail = useCallback((e: unknown) => {
    if (e instanceof LookupClientError && e.code === 'bad_invite') {
      clearInvite();
      setInvite(null);
      setInviteError(inviteErrorText(e));
    } else setMessage(MSG_UNAVAILABLE);
  }, []);

  // AI 목록. 알아보기가 끝날 때마다 다시 받는다
  const liveDone = live?.finished ?? false;
  useEffect(() => {
    if (!invite) return;
    let on = true;
    getSpace(spaceId, { invite, base })
      .then((space) => {
        if (!on) return;
        saveInvite(invite);
        setAgents(space?.agents ?? []);
      })
      .catch((e) => on && fail(e));
    return () => {
      on = false;
    };
  }, [invite, spaceId, base, liveDone, fail]);

  const rows = useMemo(() => mergeAgents(agents ?? [], live), [agents, live]);
  const current = rows.find((r) => r.agentId === selected) ?? null;
  const currentState = current?.state;

  // 고른 AI의 걸음. 그 AI가 끝나면 한 번 더 받는다
  useEffect(() => {
    if (!invite || !selected) return;
    let on = true;
    getTrail(spaceId, selected, { invite, base })
      .then((list) => on && setSteps((all) => ({ ...all, [selected]: list })))
      .catch((e) => on && fail(e));
    return () => {
      on = false;
    };
  }, [invite, selected, spaceId, base, currentState, fail]);

  const loadShot = useCallback(
    (shotId: string) => (invite ? getShotBlobUrl(spaceId, shotId, { invite, base }) : Promise.reject(new Error('no invite'))),
    [invite, spaceId, base],
  );

  const busy = rows.some((r) => BUSY.includes(r.state));
  const shown = selected ? mergeSteps(steps[selected] ?? [], live?.steps ?? [], selected) : [];
  const latestShot = [...shown].reverse().find((s) => s.shotId)?.shotId ?? null;

  const clear = async () => {
    if (!invite) return;
    setConfirming(false);
    try {
      await clearTrail(spaceId, { invite, base });
      setSteps({});
      onCleared();
      setMessage('정리했습니다');
    } catch (e) {
      if (e instanceof LookupClientError && e.code === 'busy') setMessage(MSG_BUSY);
      else fail(e);
    }
  };

  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-labelledby="ws-title"
      data-testid="workspace"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) ref.current?.close();
      }}
    >
      <div className="sheet-in">
        <div className="sheet-head">
          <div>
            <span className="eyebrow">AI 작업 화면</span>
            <h2 id="ws-title">{current ? current.placeName : '이 여행에서 일한 AI'}</h2>
          </div>
          <button type="button" className="btn ghost" onClick={() => ref.current?.close()}>
            닫기
          </button>
        </div>

        {!invite ? (
          <InviteDialog
            error={inviteError}
            onSubmit={(code) => {
              setInviteError(null);
              setInvite(code);
            }}
            onCancel={() => ref.current?.close()}
          />
        ) : (
          <>
            <div className="lk-row">
              {current ? (
                <button type="button" className="btn ghost small" onClick={() => setSelected(null)}>
                  AI 목록
                </button>
              ) : null}
              <button type="button" className="btn small" disabled={busy || confirming} onClick={() => setConfirming(true)}>
                정리하기
              </button>
            </div>
            {busy ? <p className="hint">{MSG_BUSY}</p> : null}
            {confirming ? (
              <div className="lk-confirm" role="alertdialog" aria-label="정리하기">
                <p>{MSG_ASK_CLEAR}</p>
                <div className="lk-row">
                  <button type="button" className="btn primary small" onClick={() => void clear()}>
                    지우기
                  </button>
                  <button type="button" className="btn ghost small" onClick={() => setConfirming(false)}>
                    그만두기
                  </button>
                </div>
              </div>
            ) : null}
            {message ? (
              <p className="lk-msg" role="status" data-testid="workspace-message">
                {message}
              </p>
            ) : null}

            {zoom ? (
              <div className="lk-zoom" data-testid="shot-zoom">
                <Shot shotId={zoom} loadShot={loadShot} alt="AI가 본 화면" className="lk-big" />
                <button type="button" className="btn ghost small" onClick={() => setZoom(null)}>
                  사진 닫기
                </button>
              </div>
            ) : null}

            {current ? (
              <>
                {current.state === 'running' && latestShot ? (
                  <Shot shotId={latestShot} loadShot={loadShot} alt="AI가 지금 보는 화면" className="lk-big" />
                ) : null}
                <TrailList steps={shown} loadShot={loadShot} onZoom={setZoom} />
              </>
            ) : agents === null && !message ? (
              <p className="hint">불러오는 중</p>
            ) : rows.length === 0 ? (
              <p className="hint">이 여행에서 일한 AI가 아직 없습니다.</p>
            ) : (
              <ul className="lk-agents" data-testid="agents">
                {rows.map((r) => (
                  <li key={r.agentId}>
                    <button type="button" className="placebtn" onClick={() => setSelected(r.agentId)}>
                      <span className="placebtn-name">{r.placeName}</span>
                      <span className="placebtn-state">{STATE_TEXT[r.state]}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </dialog>
  );
}
