// 공식 출처 판단(05의 4-4절). 여기 없는 호스트는 모두 공식이 아니다.
// Claude가 "공식 누리집"이라고 해도 바뀌지 않는다.

/** 늘 공식인 호스트. 호스트가 이것과 같거나 '.'+이것으로 끝나야 한다 */
export const ALWAYS_OFFICIAL_SUFFIXES: readonly string[] = ['.go.kr', 'visitkorea.or.kr'];

/**
 * 장소별 공식 호스트. data/gyeongju/places.json의 verification.sources 중
 * 장소 자체 누리집만 손으로 옮겼다. 확신이 없으면 넣지 않는다.
 * .go.kr 누리집(예: 국립경주박물관)은 위 목록이 이미 덮으므로 다시 적지 않는다.
 * 데이터·확인 역할이 검토한다.
 */
export const PLACE_OFFICIAL_HOSTS: Readonly<Record<string, readonly string[]>> = {
  'gj-bulguksa': ['bulguksa.or.kr'],
  'gj-seokguram': ['seokguram.org'],
  'gj-lahan-select': ['lahanhotels.com'],
  'gj-hilton': ['hilton.com'],
};

// tsconfig가 core와 같아 lib에 DOM, Node 타입이 없다. 쓰는 칸만 적는다.
// 실행할 때는 Node와 브라우저 모두 전역 URL이 있다.
declare const URL: new (url: string) => { protocol: string; hostname: string };

function hostMatches(host: string, suffix: string): boolean {
  const bare = suffix.replace(/^\./, '').toLowerCase();
  if (bare === '') return false;
  return host === bare || host.endsWith(`.${bare}`);
}

/** 주소의 호스트가 공식 출처인가. extraHosts는 시험용 가짜 호스트를 넣는 자리다 */
export function isOfficialHost(
  url: string,
  placeId: string | null,
  extraHosts: readonly string[] = [],
): boolean {
  let parsed: { protocol: string; hostname: string };
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (host === '') return false;

  const placeHosts = placeId ? (PLACE_OFFICIAL_HOSTS[placeId] ?? []) : [];
  return [...ALWAYS_OFFICIAL_SUFFIXES, ...placeHosts, ...extraHosts].some((s) => hostMatches(host, s));
}
