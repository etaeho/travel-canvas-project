import { useState, type ReactNode } from 'react';
import { COUNT_MAX, COUNT_MIN, clampCount, countWhileTyping } from '../lib/draft';
import { limitLabel } from '../lib/format';

export function Chips(props: {
  label: string;
  options: string[];
  selected: string[];
  onChange: (next: string[]) => void;
}) {
  const { label, options, selected, onChange } = props;
  return (
    <div className="chips" role="group" aria-label={label}>
      {options.map((o) => {
        const on = selected.includes(o);
        return (
          <button
            key={o}
            type="button"
            className={on ? 'chip on' : 'chip'}
            aria-pressed={on}
            onClick={() => onChange(on ? selected.filter((s) => s !== o) : [...selected, o])}
          >
            {on ? '✓ ' : ''}
            {o}
          </button>
        );
      })}
    </div>
  );
}

/** A limit in minutes. "한도 없음" is offered only when an older saved value has it. */
export function LimitSelect(props: {
  id: string;
  value: number | null;
  choices: number[];
  onChange: (v: number | null) => void;
}) {
  const { id, value, choices, onChange } = props;
  const all = value !== null && !choices.includes(value) ? [...choices, value].sort((a, b) => a - b) : choices;
  return (
    <select
      id={id}
      value={value === null ? '' : String(value)}
      onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
    >
      {all.map((c) => (
        <option key={c} value={c}>
          {limitLabel(c)}
        </option>
      ))}
      {value === null ? <option value="">{limitLabel(null)}</option> : null}
    </select>
  );
}

/** The party size. Typing is free; the value is tidied when the field is left. */
export function CountField(props: { id: string; value: number; onChange: (v: number) => void }) {
  const { id, value, onChange } = props;
  const [text, setText] = useState(String(value));
  // The value can change from outside (the example, "모두 비우기"). Then the field follows it.
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    if (countWhileTyping(text) !== value) setText(String(value));
  }
  const step = (by: number) => {
    const next = clampCount(String(value + by), value);
    setText(String(next));
    onChange(next);
  };
  return (
    <div className="stepper">
      <button type="button" aria-label="한 명 줄이기" disabled={value <= COUNT_MIN} onClick={() => step(-1)}>
        −
      </button>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        value={text}
        onChange={(e) => {
          const next = e.target.value.replace(/[^0-9]/g, '').slice(0, 2);
          setText(next);
          const n = countWhileTyping(next);
          if (n !== null) onChange(n);
        }}
        onBlur={() => {
          const n = clampCount(text, value);
          setText(String(n));
          if (n !== value) onChange(n);
        }}
      />
      <span>명</span>
      <button type="button" aria-label="한 명 늘리기" disabled={value >= COUNT_MAX} onClick={() => step(1)}>
        +
      </button>
    </div>
  );
}

export function YesNo(props: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  const { label, value, onChange } = props;
  return (
    <div className="seg" role="group" aria-label={label}>
      {[true, false].map((v) => (
        <button
          key={String(v)}
          type="button"
          className={value === v ? 'segbtn on' : 'segbtn'}
          aria-pressed={value === v}
          onClick={() => onChange(v)}
        >
          {v ? '예' : '아니요'}
        </button>
      ))}
    </div>
  );
}

export function Row(props: { label: ReactNode; htmlFor?: string; hint?: string; children: ReactNode }) {
  const { label, htmlFor, hint, children } = props;
  return (
    <div className="row">
      <div className="row-main">
        {htmlFor ? (
          <label className="row-label" htmlFor={htmlFor}>
            {label}
          </label>
        ) : (
          <span className="row-label">{label}</span>
        )}
        <div className="row-control">{children}</div>
      </div>
      {hint ? <p className="hint">{hint}</p> : null}
    </div>
  );
}

export function Tag(props: { tone: 'good' | 'bad' | 'info' | 'idle'; children: ReactNode }) {
  return <span className={`tag t-${props.tone}`}>{props.children}</span>;
}
