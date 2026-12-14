// 결과 카드(05의 5절 "카드", 03의 3절). 줄마다 확인 상태와 출처를 붙인다.
import type { ReactNode } from 'react';
import type { LookupResult } from '@needed/lookup';
import { Tag } from '../components/controls';
import { NO_SOURCE, fieldRows, resultHeadline, type CardRow } from './format';

export function LookupCard(props: {
  result: LookupResult;
  onRetry?: () => void;
  /** 줄 바로 아래에 더 보일 것(충돌 값 고르기 자리) */
  below?: (row: CardRow) => ReactNode;
}) {
  const { result, onRetry, below } = props;
  const headline = resultHeadline(result);
  const rows = fieldRows(result);
  return (
    <section className="lk-card" aria-label="AI가 알아본 결과" data-testid="lookup-card" data-ended={result.endedBy}>
      <h3>AI가 알아본 결과</h3>
      {headline ? (
        <p className="lk-headline" data-testid="lookup-headline">
          {headline}
        </p>
      ) : null}
      <dl className="lk-rows">
        {rows.map((row) => (
          <div key={row.key} className={`lk-r lk-${row.kind}`} data-testid="lookup-row" data-key={row.key}>
            <dt>{row.label}</dt>
            <dd>
              <span className="lk-value">{row.value}</span>
              {row.badge || row.checkedAt || row.sources.length > 0 || row.link ? (
                <span className="lk-meta">
                  {row.badge ? <Tag tone={row.badge.tone}>{row.badge.label}</Tag> : null}
                  {row.checkedAt ? <span className="muted">{row.checkedAt}</span> : null}
                  {row.link ? (
                    <a href={row.link.url} target="_blank" rel="noopener noreferrer">
                      {row.link.label}
                      <span className="sr"> (새 창)</span>
                    </a>
                  ) : null}
                  {row.sources.map((s, i) =>
                    s.url ? (
                      <a key={`${i}-${s.url}`} href={s.url} target="_blank" rel="noopener noreferrer" data-testid="lookup-source">
                        출처 {s.label}
                        <span className="sr"> (새 창)</span>
                      </a>
                    ) : (
                      <span key={`${i}-${s.label}`} className="muted" data-testid="lookup-source">
                        {s.label === NO_SOURCE ? s.label : `출처 ${s.label}`}
                      </span>
                    ),
                  )}
                </span>
              ) : null}
              {below ? below(row) : null}
            </dd>
          </div>
        ))}
      </dl>
      {onRetry ? (
        <button type="button" className="btn small" onClick={onRetry}>
          다시 알아보기
        </button>
      ) : null}
    </section>
  );
}
