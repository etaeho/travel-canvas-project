// 일정표 위의 "일정 전체 알아보기" 자리. 고르기 → (암호) → 장소별 진행.
import { useState } from 'react';
import type { LookupResult } from '@needed/lookup';
import { defaultSelection, type BatchItem } from './batch';
import { BatchChooser, BatchProgress } from './BatchProgress';
import { InviteDialog } from './InviteDialog';
import { loadInvite } from './invite';
import { MSG_UNAVAILABLE, inviteErrorText } from './LookupPanel';
import type { BatchControl } from './useBatch';

export function BatchPanel(props: {
  items: BatchItem[];
  recent: Record<string, LookupResult>;
  control: BatchControl;
  onOpen: (result: LookupResult) => void;
  onClose: () => void;
}) {
  const { items, recent, control, onOpen, onClose } = props;
  const [selected, setSelected] = useState(() => defaultSelection(items, recent));
  const [asking, setAsking] = useState<{ error: string | null } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  // 지난 진행이 있으면 그것부터 보인다. "다시 고르기"로 고르기 화면에 간다
  const [choosing, setChoosing] = useState(() => control.state === null);
  const showing = !choosing && control.state !== null;

  const run = async (invite: string) => {
    setAsking(null);
    setMessage(null);
    setChoosing(false);
    const chosen = items.filter((i) => selected.has(i.key)).map((i) => i.request);
    const out = await control.start(chosen, invite);
    if (out.kind === 'bad_invite') setAsking({ error: inviteErrorText(out.error) });
    else if (out.kind === 'unavailable') {
      setMessage(MSG_UNAVAILABLE);
      setChoosing(true);
    }
  };
  const begin = () => {
    const invite = loadInvite();
    if (invite) void run(invite);
    else setAsking({ error: null });
  };

  return (
    <section className="lk-batch" aria-labelledby="batch-title" data-testid="batch">
      <div className="lk-batch-top">
        <h2 id="batch-title">일정 전체 알아보기</h2>
        {!control.running ? (
          <button type="button" className="btn ghost small" onClick={onClose}>
            닫기
          </button>
        ) : null}
      </div>
      {asking ? (
        <InviteDialog error={asking.error} onSubmit={(invite) => void run(invite)} onCancel={() => setAsking(null)} />
      ) : showing ? (
        <>
          <BatchProgress
            state={control.state!}
            running={control.running}
            onStopAll={control.stopAll}
            onStopOne={control.stopOne}
            onOpen={onOpen}
          />
          {!control.running ? (
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                setSelected(defaultSelection(items, recent));
                setChoosing(true);
              }}
            >
              다시 고르기
            </button>
          ) : null}
        </>
      ) : (
        <>
          {message ? (
            <p className="lk-msg" role="status" data-testid="lookup-message">
              {message}
            </p>
          ) : null}
          <BatchChooser
            items={items}
            recent={recent}
            selected={selected}
            onToggle={(key) =>
              setSelected((s) => {
                const next = new Set(s);
                if (next.has(key)) next.delete(key);
                else next.add(key);
                return next;
              })
            }
            onStart={begin}
            onCancel={onClose}
          />
        </>
      )}
    </section>
  );
}
