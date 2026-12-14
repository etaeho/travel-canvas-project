// 진행 알림의 말(03의 8절 "진행 알림이 나가는 때", 5절 문구 모음).
import { isBlogHost, siteLabel } from './site-labels';

/** 받침이 있으면 '이', 없으면 '가'. 한글로 끝나지 않으면 '이(가)' */
function subjectParticle(word: string): string {
  const last = word.trim().at(-1);
  if (!last) return '이(가)';
  const code = last.charCodeAt(0);
  if (code < 0xac00 || code > 0xd7a3) return '이(가)';
  return (code - 0xac00) % 28 === 0 ? '가' : '이';
}

/**
 * 새 사이트를 처음 열 때의 말. 블로그면 지금까지 연 블로그 수로 묶는다.
 * @param blogCount 이 호스트까지 넣어 센 블로그 호스트 수
 */
export function openingLabel(host: string, blogCount: number): string {
  if (isBlogHost(host)) return `블로그 후기 ${blogCount}곳 읽는 중`;
  return `${siteLabel(host)} 확인 중`;
}

/** 사이트가 막았을 때의 말 */
export function blockedLabel(host: string): string {
  const label = siteLabel(host);
  return `${label}${subjectParticle(label)} 막아서 넘어갑니다`;
}
