// 사이트 이름표(05의 8절 X10). 진행 알림과 걸음 기록에 쓴다.
// 아는 호스트는 이름표를, 블로그는 "블로그"로 묶고, 모르면 호스트 그대로 쓴다.

/** 호스트(그 하위 포함) → 이름표 */
const KNOWN_SITES: readonly [string, string][] = [
  ['gyeongju.go.kr', '경주시 관광 안내'],
  ['gyeongju.museum.go.kr', '국립경주박물관 누리집'],
  ['visitkorea.or.kr', '대한민국 구석구석'],
  ['bulguksa.or.kr', '불국사 누리집'],
  ['seokguram.org', '석굴암 누리집'],
  ['map.naver.com', '네이버 지도'],
  ['map.kakao.com', '카카오맵'],
  ['maps.google.com', '구글 지도'],
];

/** 블로그 호스트(그 하위 포함) */
const BLOG_HOSTS: readonly string[] = ['blog.naver.com', 'tistory.com', 'brunch.co.kr', 'blog.daum.net', 'velog.io'];

function normalize(host: string): string {
  return host.trim().toLowerCase().replace(/\.$/, '');
}

function under(host: string, base: string): boolean {
  return host === base || host.endsWith(`.${base}`);
}

export function isBlogHost(host: string): boolean {
  const h = normalize(host);
  return BLOG_HOSTS.some((b) => under(h, b));
}

export function siteLabel(host: string): string {
  const h = normalize(host);
  if (isBlogHost(h)) return '블로그';
  // 더 긴(더 좁은) 호스트를 먼저 본다
  const match = [...KNOWN_SITES].sort((a, b) => b[0].length - a[0].length).find(([base]) => under(h, base));
  return match ? match[1] : h;
}
