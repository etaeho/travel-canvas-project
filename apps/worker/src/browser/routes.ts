// 저장 페이지 대응표에서 답 찾기. Playwright 실행기와 가짜 실행기가 같이 쓴다.
//
// 넘기기(3xx)는 여기서 직접 따라간다. Chromium은 요청 가로채기로 3xx를 주면
// 넘겨진 다음 요청을 가로채지 않고 바깥 네트워크로 보낸다(2026-12-14 이 환경에서 확인).
// 그래서 넘길 곳마다 주소 검사를 하고, 통과하면 그 저장 페이지를 바로 준다.
import type { NavigationGuard, RouteResponse, RouteTable } from './runner';

const MAX_REDIRECTS = 5;

/** 주소로 저장 페이지를 찾는다. # 뒤는 보지 않는다. 그대로 없으면 ? 뒤를 떼고 한 번 더 본다 */
export function findRoute(routes: RouteTable, url: string): RouteResponse | null {
  const noHash = url.split('#')[0] ?? url;
  const exact = routes[noHash];
  if (exact) return exact;
  const noQuery = noHash.split('?')[0] ?? noHash;
  return routes[noQuery] ?? null;
}

export type RouteOutcome =
  | { kind: 'response'; finalUrl: string; response: RouteResponse }
  /** 넘길 곳이 주소 검사에 걸렸다 */
  | { kind: 'blocked'; blockedUrl: string }
  /** 대응표에 없다. 바깥으로 나가지 않고 끊는다 */
  | { kind: 'missing'; url: string };

/** 3xx를 따라가며 저장 페이지를 찾는다. 첫 주소의 검사는 부르는 쪽이 이미 했다 */
export async function resolveRoute(
  routes: RouteTable,
  url: string,
  guard: NavigationGuard,
): Promise<RouteOutcome> {
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const response = findRoute(routes, current);
    if (!response) return { kind: 'missing', url: current };
    const location = headerOf(response, 'location');
    if (response.status < 300 || response.status >= 400 || location === null) {
      return { kind: 'response', finalUrl: current, response };
    }
    const next = new URL(location, current).toString();
    if (!(await guard(next))) return { kind: 'blocked', blockedUrl: next };
    current = next;
  }
  return { kind: 'missing', url: current };
}

function headerOf(response: RouteResponse, name: string): string | null {
  for (const [key, value] of Object.entries(response.headers)) {
    if (key.toLowerCase() === name) return value;
  }
  return null;
}
