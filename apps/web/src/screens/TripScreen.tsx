import { useState } from 'react';
import type { Draft } from '../lib/draft';
import { BUDGET_MAX_MANWON, readBudget, tripProblems } from '../lib/draft';
import { dateRangeLabel, nightsLabel } from '../lib/format';
import { CountField, Row, YesNo } from '../components/controls';
import { DAY_END, DAY_START } from '../lib/core-extra';


const budgetText = (krw: number | null): string => (krw === null ? '' : String(krw / 10000));

export function TripScreen(props: {
  draft: Draft;
  step: string;
  /** one line about the example, shown next to the button that loads it */
  exampleSummary: string;
  /** picks whose fixed date fell outside the new dates */
  unfixedNames: string[];
  onChange: (patch: Partial<Draft>) => void;
  onNext: () => void;
  onEditPrefs: () => void;
  onLoadExample: () => void;
  onClear: () => void;
}) {
  const { draft, step, exampleSummary, unfixedNames, onChange, onNext, onEditPrefs, onLoadExample, onClear } = props;
  const [budget, setBudget] = useState(() => budgetText(draft.budgetPerPerson));
  const read = readBudget(budget);
  // The example or "모두 비우기" replaced the answers: show the new budget.
  const [seen, setSeen] = useState(draft.budgetPerPerson);
  if (seen !== draft.budgetPerPerson) {
    setSeen(draft.budgetPerPerson);
    if (read.problem || read.value !== draft.budgetPerPerson) setBudget(budgetText(draft.budgetPerPerson));
  }

  const problems = [...tripProblems(draft), ...(read.problem ? [read.problem] : [])];
  const nights = nightsLabel(draft.startDate, draft.endDate);

  return (
    <form
      className="screen"
      onSubmit={(e) => {
        e.preventDefault();
        if (problems.length === 0) onNext();
      }}
    >
      <header className="screen-head">
        <span className="eyebrow">{step} · 여행 조건</span>
        <h1>어디로, 언제, 누구와?</h1>
      </header>

      <div className="example">
        <p>
          <b>예시로 먼저 볼 수 있습니다.</b> {exampleSummary}
        </p>
        <div className="example-actions">
          <button type="button" className="btn" onClick={onLoadExample}>
            예시 불러오기
          </button>
          <button type="button" className="btn ghost" onClick={onClear}>
            모두 비우기
          </button>
        </div>
      </div>

      <Row label="어디로" hint="지금은 경주만 됩니다.">
        <strong>{draft.city}</strong>
      </Row>
      <Row label="가는 날" htmlFor="trip-start">
        <input id="trip-start" type="date" value={draft.startDate} onChange={(e) => onChange({ startDate: e.target.value })} />
      </Row>
      <Row label="오는 날" htmlFor="trip-end" hint={nights ? `${dateRangeLabel(draft.startDate, draft.endDate)} · ${nights}` : undefined}>
        <input id="trip-end" type="date" min={draft.startDate || undefined} value={draft.endDate} onChange={(e) => onChange({ endDate: e.target.value })} />
      </Row>
      {unfixedNames.length > 0 ? (
        <p className="notice" role="status" data-testid="unfixed">
          날짜가 바뀌어 {unfixedNames.join(', ')}의 정해 둔 날짜와 시간을 풀었습니다. 꼭 갈 곳에는 그대로 있습니다.
        </p>
      ) : null}
      <Row label="인원" htmlFor="trip-count">
        <CountField id="trip-count" value={draft.count} onChange={(count) => onChange({ count })} />
      </Row>
      <Row label="어르신이 함께 가나요" hint="함께 가면 덜 걷고 덜 다니게 짭니다.">
        <YesNo label="어르신이 함께 가나요" value={draft.withElder} onChange={(v) => onChange({ withElder: v })} />
      </Row>
      <Row
        label="한 사람 예산 (선택)"
        htmlFor="trip-budget"
        hint="비워 두면 예산을 따지지 않습니다. 경주까지 오가는 값은 뺀 값입니다."
      >
        <span className="unit">
          <input
            id="trip-budget"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            placeholder="없음"
            aria-describedby="trip-budget-echo"
            value={budget}
            onChange={(e) => {
              const text = e.target.value.replace(/[^0-9.]/g, '').slice(0, 7);
              setBudget(text);
              const next = readBudget(text);
              if (!next.problem) onChange({ budgetPerPerson: next.value });
            }}
          />
          만 원
        </span>
        <span id="trip-budget-echo" className="echo" data-testid="budget-echo">
          {read.echo ?? (read.problem ? `${BUDGET_MAX_MANWON}만 원까지` : '')}
        </span>
      </Row>
      <Row label="도착 시각" htmlFor="trip-arrive" hint={`첫날 경주에 닿는 시각입니다. 비워 두면 ${DAY_START}부터 짭니다.`}>
        <input id="trip-arrive" type="time" value={draft.arriveAt} onChange={(e) => onChange({ arriveAt: e.target.value })} />
      </Row>
      <Row label="떠나는 시각" htmlFor="trip-leave" hint={`마지막 날 경주를 떠나는 시각입니다. 비워 두면 ${DAY_END}까지 짭니다.`}>
        <input id="trip-leave" type="time" value={draft.leaveBy} onChange={(e) => onChange({ leaveBy: e.target.value })} />
      </Row>

      {problems.length > 0 ? (
        <ul className="problems" role="alert">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      ) : null}

      <div className="actions sticky">
        <button type="button" className="btn ghost" onClick={onEditPrefs}>
          취향 고치기
        </button>
        <button type="submit" className="btn primary" disabled={problems.length > 0}>
          다음
        </button>
      </div>
    </form>
  );
}
