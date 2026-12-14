// 일정 전체 알아보기의 두 화면(03의 S13). 알아볼 장소 고르기, 그리고 장소마다 한 줄 진행.
import type { LookupResult } from '@needed/lookup';
import { Tag } from '../components/controls';
import { batchCounts, batchSummary, rowStatus, type BatchItem, type BatchState } from './batch';

export function BatchChooser(props: {
  items: BatchItem[];
  recent: Record<string, LookupResult>;
  selected: Set<string>;
  onToggle: (key: string) => void;
  onStart: () => void;
  onCancel: () => void;
}) {
  const { items, recent, selected, onToggle, onStart, onCancel } = props;
  return (
    <div className="lk-batch-in">
      <p className="hint">알아볼 곳을 고르세요. 동시에 5곳까지 알아봅니다.</p>
      <ul className="lk-choose">
        {items.map((item) => (
          <li key={item.key}>
            <label className="check lk-choice" data-testid="batch-choice">
              <input type="checkbox" checked={selected.has(item.key)} onChange={() => onToggle(item.key)} />
              <span className="lk-choice-name">{item.name}</span>
              {recent[item.key] ? <Tag tone="info">최근 결과 있음</Tag> : null}
            </label>
          </li>
        ))}
      </ul>
      <div className="lk-row">
        <button type="button" className="btn primary" disabled={selected.size === 0} onClick={onStart}>
          시작 · {selected.size}곳
        </button>
        <button type="button" className="btn ghost" onClick={onCancel}>
          그만두기
        </button>
      </div>
    </div>
  );
}

export function BatchProgress(props: {
  state: BatchState;
  running: boolean;
  onStopAll: () => void;
  onStopOne: (agentId: string) => void;
  onOpen: (result: LookupResult) => void;
}) {
  const { state, running, onStopAll, onStopOne, onOpen } = props;
  const { finished, total } = batchCounts(state);
  return (
    <div className="lk-batch-in" data-testid="batch-progress">
      <div className="lk-batch-head">
        <b role="status">
          {finished}/{total}곳 끝남
        </b>
        {running ? (
          <button type="button" className="btn ghost small" onClick={onStopAll}>
            모두 멈추기
          </button>
        ) : null}
      </div>
      <ul className="lk-batch-rows">
        {state.rows.map((row) => {
          const st = rowStatus(row);
          return (
            <li key={row.agentId} className="lk-batch-row" data-testid="batch-row" data-state={row.state}>
              <b className="lk-batch-name">{row.placeName}</b>
              {st.canOpen && row.result ? (
                <button type="button" className="lk-link lk-batch-line" onClick={() => onOpen(row.result!)}>
                  {st.text}
                </button>
              ) : (
                <span className="lk-batch-line">{st.text}</span>
              )}
              <span className="lk-batch-acts">
                {st.conflict && row.result ? (
                  <button type="button" className="btn small" onClick={() => onOpen(row.result!)}>
                    다른 값 있음
                  </button>
                ) : null}
                {st.canStop && running ? (
                  <button type="button" className="btn ghost small" onClick={() => onStopOne(row.agentId)} aria-label={`${row.placeName} 멈추기`}>
                    멈추기
                  </button>
                ) : null}
              </span>
            </li>
          );
        })}
      </ul>
      {state.message ? (
        <p className="lk-msg" role="alert">
          {state.message}
        </p>
      ) : null}
      {state.finished && !running ? (
        <p className="lk-msg" data-testid="batch-summary">
          {batchSummary(state)}
        </p>
      ) : null}
    </div>
  );
}
