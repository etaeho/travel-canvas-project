// AI 작업 화면의 걸음 목록(03의 S14). 시각, 사이트, 한 일, 작은 사진.
// 사진은 암호가 있어야 받으니 부르는 쪽이 준 loadShot으로 blob: 주소를 받는다.
import { useEffect, useState } from 'react';
import type { TrailStep } from '@needed/lookup';
import { sourceHost } from '../lib/format';
import { kstTime } from './format';

export type LoadShot = (shotId: string) => Promise<string>;

/** 작은 사진 하나. 다 쓰면 blob: 주소를 푼다 */
export function Shot(props: { shotId: string; loadShot: LoadShot; alt: string; className?: string }) {
  const { shotId, loadShot, alt, className } = props;
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    let made: string | null = null;
    setUrl(null);
    setFailed(false);
    loadShot(shotId)
      .then((u) => {
        made = u;
        if (live) setUrl(u);
        else URL.revokeObjectURL(u);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [shotId, loadShot]);
  if (failed) return <span className={`lk-shot-missing ${className ?? ''}`}>사진 없음</span>;
  return url ? <img className={className} src={url} alt={alt} draggable={false} /> : <span className={`lk-shot-wait ${className ?? ''}`} />;
}

export function TrailList(props: { steps: TrailStep[]; loadShot: LoadShot; onZoom: (shotId: string) => void }) {
  const { steps, loadShot, onZoom } = props;
  if (steps.length === 0) return <p className="hint">남은 걸음이 없습니다.</p>;
  return (
    <ol className="lk-trail" data-testid="trail">
      {steps.map((s) => (
        <li key={s.seq} className={`lk-step lk-${s.outcome}`} data-testid="trail-step">
          <time className="lk-step-time">{kstTime(s.at)}</time>
          <div className="lk-step-body">
            <span className="lk-step-site">{s.siteLabel ?? (s.url ? sourceHost(s.url) : '')}</span>
            <span className="lk-step-label">{s.label}</span>
            {s.url ? (
              <a href={s.url} target="_blank" rel="noopener noreferrer" className="lk-step-url">
                {sourceHost(s.url)}
                <span className="sr"> (새 창)</span>
              </a>
            ) : null}
          </div>
          {s.shotId ? (
            <button type="button" className="lk-thumb" onClick={() => onZoom(s.shotId!)} aria-label={`${s.label} 사진 크게 보기`}>
              <Shot shotId={s.shotId} loadShot={loadShot} alt="" />
            </button>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
