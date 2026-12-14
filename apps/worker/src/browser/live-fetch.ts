// 바깥 네트워크 모드에서 요청 하나를 서버가 직접 가져온다(검수 지적).
//
// Playwright는 넘기기(3xx) 사슬의 첫 주소에서만 요청 가로채기를 부른다.
// route.continue()로 보내면 서버가 로그인·내부망 주소로 넘겨도 검사 없이 따라간다.
// 그래서 넘기기를 따라가지 않게(maxRedirects: 0) 가져오고, Location마다 검사한 뒤 따라간다.
// 이름 풀이 검사(내부망 IP로 풀리는가)도 가져오기 전마다 한다.

export const MAX_REDIRECTS = 5;

/** 가져온 응답 하나. Playwright의 APIResponse를 이 모양으로 감싼다 */
export interface FetchedResponse<R> {
  status: number;
  /** 소문자 머리글 이름 */
  location: string | null;
  /** 그대로 route.fulfill에 넘길 원본 */
  raw: R;
  dispose(): Promise<void>;
}

export interface LiveFetchDeps<R> {
  /** 첫 요청. 원래 요청의 방식·머리글·본문 그대로, 넘기기는 따라가지 않는다 */
  first(): Promise<FetchedResponse<R>>;
  /** 넘긴 곳 요청. GET, 넘기기는 따라가지 않는다 */
  next(url: string): Promise<FetchedResponse<R>>;
  /** 넘긴 곳 검사. 주소 검사와 이름 풀이 검사를 함께 한다. false면 끊는다 */
  allow(url: string, from: string): Promise<boolean>;
  /** 원래 요청이 GET·HEAD가 아니면 참. 307·308은 방식을 바꾸지 않고 넘기므로 따라가지 않는다 */
  nonGet: boolean;
}

export type LiveFetchOutcome<R> =
  | { kind: 'response'; finalUrl: string; response: R }
  /** 넘긴 곳이 검사에 걸렸다 */
  | { kind: 'blocked'; blockedUrl: string }
  /** 넘기기가 너무 많거나, 따라갈 수 없는 넘기기다 */
  | { kind: 'failed'; reason: 'too-many-redirects' | 'bad-location' | 'method-redirect' };

/** 첫 주소의 검사는 부르는 쪽이 이미 했다 */
export async function fetchFollowingRedirects<R>(url: string, deps: LiveFetchDeps<R>): Promise<LiveFetchOutcome<R>> {
  let current = url;
  let response = await deps.first();
  for (let hop = 0; ; hop++) {
    const isRedirect = response.status >= 300 && response.status < 400 && response.location !== null;
    if (!isRedirect) return { kind: 'response', finalUrl: current, response: response.raw };
    await response.dispose();
    if (hop >= MAX_REDIRECTS) return { kind: 'failed', reason: 'too-many-redirects' };
    if (deps.nonGet && (response.status === 307 || response.status === 308)) return { kind: 'failed', reason: 'method-redirect' };

    let target: string;
    try {
      target = new URL(response.location as string, current).toString();
    } catch {
      return { kind: 'failed', reason: 'bad-location' };
    }
    if (!(await deps.allow(target, current))) return { kind: 'blocked', blockedUrl: target };
    current = target;
    response = await deps.next(target);
  }
}
