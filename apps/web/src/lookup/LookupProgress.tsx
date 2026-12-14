// 알아보는 중 화면(05의 5절 "진행"). 제목, 최근 줄 다섯, 남은 시간, 멈추기.
import { useEffect, useState } from 'react';
import { remainingLabel } from './format';

export const MAX_LINES = 5;

export function LookupProgress(props: {
  lines: string[];
  /** 서버가 알려 준 끝 시각(ISO). 아직 모르면 null */
  deadlineAt: string | null;
  stopping: boolean;
  onStop: () => void;
}) {
  const { lines, deadlineAt, stopping, onStop } = props;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!deadlineAt) return;
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [deadlineAt]);
  const deadline = deadlineAt ? Date.parse(deadlineAt) : Number.NaN;

  return (
    <section className="lk-progress" aria-label="알아보는 중" data-testid="lookup-progress">
      <div className="lk-progress-head">
        <span className="lk-spin" aria-hidden="true" />
        <b role="status">AI가 알아보는 중… (최대 3분)</b>
      </div>
      {lines.length > 0 ? (
        <ol className="lk-lines" aria-live="polite">
          {lines.slice(-MAX_LINES).map((line, i) => (
            <li key={`${i}-${line}`}>{line}</li>
          ))}
        </ol>
      ) : null}
      <div className="lk-progress-foot">
        <span className="muted">{Number.isNaN(deadline) ? '' : remainingLabel(deadline - now)}</span>
        <button type="button" className="btn ghost small" onClick={onStop} disabled={stopping}>
          멈추기
        </button>
      </div>
    </section>
  );
}
