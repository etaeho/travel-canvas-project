// 니디드 데이터와 새로 찾은 값이 다를 때 고르기(03의 S5, 05의 4-7절). 카드의 해당 줄 바로 아래에 둔다.
// 고르지 않으면 아무것도 바뀌지 않는다. 고른 값은 이 여행에만 쓴다.
import { useId, useState } from 'react';
import type { Conflict, HoursValue } from '@needed/lookup';
import { Tag } from '../components/controls';
import { hoursLines, sourceHost, subjectParticle } from '../lib/format';
import { overrideFromConflict, type ChosenValue, type OverrideField } from '../lib/overrides';
import { verificationBadge } from '../lib/status';
import { closedText, kstShort } from './format';

type Side = 'ours' | 'found';

function oursText(field: OverrideField, value: unknown): string {
  if (field === 'hours') {
    return Array.isArray(value) ? hoursLines({ hours: value as never, closedDays: [] }).join(', ') : '모름';
  }
  if (field === 'closedDays') return Array.isArray(value) ? closedText(value as number[]) : '모름';
  return typeof value === 'string' ? value : '모름';
}

function foundText(field: OverrideField, value: unknown): string {
  if (value === null || value === undefined) return '모름';
  if (field === 'hours') return (value as HoursValue).text ?? '모름';
  if (field === 'closedDays') return Array.isArray(value) ? closedText(value as number[]) : '모름';
  return String(value);
}

export function ConflictChooser(props: {
  /** 카드 줄 이름. 예: 영업시간 */
  label: string;
  conflict: Conflict;
  /** 지금 일정을 짠 쪽 */
  side: Side;
  onApply: (change: ChosenValue | { field: OverrideField; remove: true }) => void;
}) {
  const { label, conflict, side, onApply } = props;
  const [pick, setPick] = useState<Side>(side);
  const [seen, setSeen] = useState(side);
  // 밖에서 바뀌면(다시 짠 뒤) 따라간다
  if (seen !== side) {
    setSeen(side);
    setPick(side);
  }
  const name = useId();
  const chosen = overrideFromConflict(conflict);
  const ours = conflict.ours;
  const found = conflict.found;
  const oursBadge = verificationBadge(ours.status);
  const foundBadge = verificationBadge(found.status);
  const oursSource = ours.sources[0];

  return (
    <fieldset className="lk-conflict" data-testid="conflict" data-field={conflict.field}>
      <legend>{subjectParticle(label)} 다릅니다</legend>
      <label className="lk-opt">
        <input type="radio" name={name} checked={pick === 'ours'} onChange={() => setPick('ours')} />
        <span className="lk-opt-body">
          <span className="lk-opt-head">
            <b>니디드 정보</b> <span>{oursText(conflict.field, ours.value)}</span>
          </span>
          <span className="lk-meta">
            <Tag tone={oursBadge.tone}>{oursBadge.label}</Tag>
            {oursSource ? (
              <a href={oursSource} target="_blank" rel="noopener noreferrer">
                출처 {sourceHost(oursSource)}
                <span className="sr"> (새 창)</span>
              </a>
            ) : (
              <span className="muted">출처 없음</span>
            )}
          </span>
        </span>
      </label>
      <label className="lk-opt">
        <input type="radio" name={name} checked={pick === 'found'} disabled={!chosen} onChange={() => setPick('found')} />
        <span className="lk-opt-body">
          <span className="lk-opt-head">
            <b>새로 찾은 값</b> <span>{foundText(conflict.field, found.value)}</span>
          </span>
          <span className="lk-meta">
            <Tag tone={foundBadge.tone}>{foundBadge.label}</Tag>
            {found.checkedAt ? <span className="muted">{kstShort(found.checkedAt)}</span> : null}
            {found.sourceUrl ? (
              <a href={found.sourceUrl} target="_blank" rel="noopener noreferrer">
                출처 {sourceHost(found.sourceUrl)}
                <span className="sr"> (새 창)</span>
              </a>
            ) : (
              <span className="muted">출처 없음</span>
            )}
            {side === 'found' ? <Tag tone="info">직접 고른 값</Tag> : null}
          </span>
        </span>
      </label>
      <button
        type="button"
        className="btn small"
        disabled={pick === side}
        onClick={() => {
          if (pick === 'found' && chosen) onApply(chosen);
          else if (pick === 'ours') onApply({ field: conflict.field, remove: true });
        }}
      >
        이 값으로 일정 다시 짜기
      </button>
    </fieldset>
  );
}
