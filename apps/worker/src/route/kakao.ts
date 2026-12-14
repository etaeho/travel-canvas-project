// 카카오모빌리티 차 길찾기(04의 8절, 05의 4-1절 6단계, W-F02).
// Claude보다 먼저 부른다. 답을 받으면 route를 Claude 할 일에서 뺀다. 못 받으면 Claude에게 남긴다.
//
// 엔드포인트와 응답 모양은 scripts/geocode.mjs의 kakaoDrive에서 읽었다(2026-12-14).
// 카카오모빌리티 문서는 실제 사이트라 열지 않았다.
// - GET https://apis-navi.kakaomobility.com/v1/directions?origin={경도},{위도}&destination={경도},{위도}
// - 머리글 Authorization: KakaoAK {키}
// - 응답 routes[0].result_code(0이면 성공), result_msg, summary.distance(미터), summary.duration(초)
// 확인 필요: 출발 시각을 넣는 미래 길찾기(여행 날짜 기준)는 다른 엔드포인트다. 지금은 부르는 때 기준이다.
//
// 키는 환경 변수(KAKAO_REST_API_KEY)로만 받아 부르는 쪽이 넘긴다. 결과, 오류 말, 기록에 키를 넣지 않는다.
import type { FieldValue, LookupRequest, LookupTask, TravelValue } from '@needed/lookup';
import type { PreTask } from '../run-lookup';
import { kstIso } from '../time';

export const KAKAO_DIRECTIONS_URL = 'https://apis-navi.kakaomobility.com/v1/directions';
/** 길찾기 한 번의 시간 상한 */
const TIMEOUT_MS = 10_000;

export type KakaoFailure = 'no-key' | 'no-coords' | 'http-error' | 'no-route' | 'bad-response' | 'network';

export type KakaoResult = { ok: true; value: TravelValue } | { ok: false; reason: KakaoFailure };

interface Point {
  lat: number | null;
  lng: number | null;
}

export interface KakaoDriveOptions {
  from: Point;
  to: Point;
  key: string | undefined;
  fetch?: typeof globalThis.fetch;
  signal?: AbortSignal;
}

function hasCoords(p: Point): p is { lat: number; lng: number } {
  return typeof p.lat === 'number' && Number.isFinite(p.lat) && typeof p.lng === 'number' && Number.isFinite(p.lng);
}

/** 앞에 붙여 넣은 'KakaoAK '와 공백을 뗀다(scripts/geocode.mjs와 같다) */
function cleanKey(key: string | undefined): string {
  return (key ?? '').trim().replace(/^KakaoAK\s+/i, '').trim();
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export async function kakaoDriveTime(options: KakaoDriveOptions): Promise<KakaoResult> {
  const key = cleanKey(options.key);
  if (key === '') return { ok: false, reason: 'no-key' };
  const { from, to } = options;
  if (!hasCoords(from) || !hasCoords(to)) return { ok: false, reason: 'no-coords' };

  const url = `${KAKAO_DIRECTIONS_URL}?origin=${from.lng},${from.lat}&destination=${to.lng},${to.lat}`;
  const signals = [AbortSignal.timeout(TIMEOUT_MS), ...(options.signal ? [options.signal] : [])];
  let body: unknown;
  try {
    const response = await (options.fetch ?? globalThis.fetch)(url, {
      headers: { Authorization: `KakaoAK ${key}` },
      signal: AbortSignal.any(signals),
    });
    if (!response.ok) return { ok: false, reason: 'http-error' };
    try {
      body = await response.json();
    } catch {
      return { ok: false, reason: 'bad-response' };
    }
  } catch {
    // 오류 말에는 주소나 머리글이 섞일 수 있어 버린다
    return { ok: false, reason: 'network' };
  }

  if (!isRecord(body) || !Array.isArray(body.routes)) return { ok: false, reason: 'bad-response' };
  const route: unknown = body.routes[0];
  if (route === undefined) return { ok: false, reason: 'no-route' };
  if (!isRecord(route)) return { ok: false, reason: 'bad-response' };
  if (route.result_code !== 0) return { ok: false, reason: 'no-route' };
  const summary = route.summary;
  if (!isRecord(summary)) return { ok: false, reason: 'bad-response' };
  const { distance, duration } = summary;
  if (typeof distance !== 'number' || typeof duration !== 'number' || !(distance >= 0) || !(duration >= 0)) {
    return { ok: false, reason: 'bad-response' };
  }
  return { ok: true, value: { minutes: Math.round(duration / 60), meters: Math.round(distance), mode: 'car', source: 'kakao-mobility' } };
}

export interface KakaoRouteOptions {
  key: string | undefined;
  fetch?: typeof globalThis.fetch;
  now?: () => Date;
}

/**
 * runLookup의 먼저 할 일. 할 일에 route가 있고, 앞 장소의 수단이 차이고, 두 곳의 좌표가 있을 때만 부른다.
 * 값에는 근거 문구가 없으니 상태는 'unverified'다(05의 2절 규칙). 출처는 source: 'kakao-mobility'로 보인다.
 */
export function kakaoRouteTask(options: KakaoRouteOptions): PreTask {
  const now = options.now ?? (() => new Date());
  return async (request: LookupRequest, tasks: readonly LookupTask[], signal: AbortSignal) => {
    if (!tasks.includes('route') || request.from === null || request.from.mode !== 'car') return null;
    const out = await kakaoDriveTime({ from: request.from, to: request.place, key: options.key, fetch: options.fetch, signal });
    if (!out.ok) return null;
    const travel: FieldValue<TravelValue> = { value: out.value, status: 'unverified', sourceUrl: null, quote: null, checkedAt: kstIso(now()) };
    return { done: ['route'], fields: { travel }, label: '길찾기 확인' };
  };
}
