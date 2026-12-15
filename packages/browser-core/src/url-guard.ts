// 주소 검사(04의 3-3절, 웹 에이전트 04의 6-2절).
// AI가 가려는 주소와 브라우저 안의 모든 요청 주소를 여기서 본다.
// 판단이 서지 않으면 거부한다.
import {
  ALLOWED_SCHEMES,
  FINAL_STEP_PATH_SUBSTRINGS,
  FINAL_STEP_PATH_TOKEN_PREFIXES,
  FINAL_STEP_POST_ANYWHERE,
  FINAL_STEP_POST_TOKEN_PREFIXES,
  FINAL_STEP_POST_TRAILING,
  INTERNAL_HOST_SUFFIXES,
  LOGIN_HOSTS,
  LOGIN_HOST_FIRST_LABELS,
  LOGIN_PATH_SUBSTRINGS,
  LOGOUT_PATH_SUBSTRINGS,
  SIGNUP_PATH_SUBSTRINGS,
  SIGNUP_PATH_TOKEN_PREFIXES,
} from './url-lists';

export type UrlBlockReason =
  | 'bad-url' // 주소 모양이 아니거나 풀 수 없다
  | 'scheme' // http, https가 아니다
  | 'private-address' // 내부망
  | 'blocked-host' // 로그인 호스트
  | 'blocked-path' // 로그인·결제·예약 신청·가입 경로
  | 'resolve-failed'; // 이름을 IP로 풀지 못했다

export type UrlCheck = { ok: true } | { ok: false; reason: UrlBlockReason };

/** 주소의 뜻. 거부 이유(scheme, private-address, bad-url)도 함께 쓴다 */
export type UrlClass =
  | 'ok'
  | 'login' // 로그인 경로나 로그인 호스트
  | 'signup' // 가입
  | 'logout' // 로그아웃
  | 'final-step' // 결제, 예약 신청 확정
  | 'scheme'
  | 'private-address'
  | 'bad-url';

/** 이름 → IP 목록. 시험에서는 가짜를 넣는다 */
export type Resolve = (host: string) => Promise<readonly string[]>;

const OK: UrlCheck = { ok: true };
const no = (reason: UrlBlockReason): UrlCheck => ({ ok: false, reason });

/** 경로의 뜻. 아무것도 아니면 null */
type PathClass = 'login' | 'signup' | 'logout' | 'final-step';

/** 주소를 풀어 뜻을 정한다. classifyUrl과 checkUrl이 함께 쓴다 */
function analyze(url: string, strict: boolean): { cls: UrlClass; loginHost: boolean } {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { cls: 'bad-url', loginHost: false };
  }
  if (!ALLOWED_SCHEMES.includes(parsed.protocol.toLowerCase())) return { cls: 'scheme', loginHost: false };

  // URL은 '@' 앞의 사용자 이름을 떼고, 10진수 IP와 퍼센트 인코딩을 풀어 hostname에 둔다.
  const hostCheck = checkHostName(normalizeHost(parsed.hostname));
  if (!hostCheck.ok && hostCheck.reason !== 'blocked-host') {
    return { cls: hostCheck.reason === 'private-address' ? 'private-address' : 'bad-url', loginHost: false };
  }
  const loginHost = !hostCheck.ok;

  // 검색어(?q=)와 # 뒤는 보지 않는다. 경로로만 판단한다.
  const path = decodePath(parsed.pathname);
  if (path === null) return { cls: 'bad-url', loginHost };
  const pathClass = classifyPath(path, strict);
  if (pathClass !== null) return { cls: pathClass, loginHost };
  return { cls: loginHost ? 'login' : 'ok', loginHost };
}

/**
 * 주소의 뜻을 준다. 웹 제어 MCP가 뜻에 따라 다르게 다룬다.
 * 마지막 단계는 긴 경로만 본다(짧은 마디 pay, order는 보지 않는다).
 * 여러 뜻이 겹치면 더 조심할 쪽: 마지막 단계 > 로그아웃 > 가입 > 로그인.
 */
export function classifyUrl(url: string): UrlClass {
  return analyze(url, true).cls;
}

/**
 * AI가 가려는 주소, 또는 브라우저 안의 문서 요청 주소를 본다. DNS는 보지 않는다.
 * 웹 에이전트용. 로그인·가입·로그아웃·마지막 단계(짧은 마디 포함)를 모두 막는다.
 */
export function checkUrl(url: string): UrlCheck {
  const { cls, loginHost } = analyze(url, false);
  if (cls === 'scheme' || cls === 'private-address') return no(cls);
  if (loginHost) return no('blocked-host'); // 호스트를 경로보다 먼저 본다
  if (cls === 'bad-url') return no('bad-url');
  if (cls !== 'ok') return no('blocked-path');
  return OK;
}

/**
 * 경로가 마지막 단계인가. strict가 참이면 긴 경로만, 거짓이면 짧은 마디(pay, order)도 본다.
 * 경로는 퍼센트 인코딩을 풀고 소문자로 바꿔 본다. 풀 수 없으면 판단이 서지 않으니 참.
 */
export function isFinalStepPath(path: string, options: { strict: boolean }): boolean {
  const decoded = decodePath(path);
  if (decoded === null) return true;
  return isFinalStepDecoded(decoded, options.strict);
}

/**
 * GET이 아닌 요청의 경로가 마지막 단계인가. isFinalStepPath(strict 거짓)에 더해
 * 예약·후기·댓글·승인·graphql 마디도 본다. 풀 수 없으면 판단이 서지 않으니 참.
 */
export function isFinalStepPostPath(path: string): boolean {
  const decoded = decodePath(path);
  if (decoded === null) return true;
  if (isFinalStepDecoded(decoded, false)) return true;
  const tokens = tokensOf(decoded);
  if (tokens.some((t) => FINAL_STEP_POST_ANYWHERE.some((p) => t.startsWith(p)))) return true;
  return tokens.some(
    (t, i) =>
      FINAL_STEP_POST_TOKEN_PREFIXES.some((p) => t.startsWith(p)) &&
      tokens.slice(i + 1).every((rest) => FINAL_STEP_POST_TRAILING.includes(rest) || /^\d+$/.test(rest)),
  );
}

/** 이름을 IP로 푼 결과까지 본다. 공개 이름이 내부망으로 풀리면 거부 */
export async function checkResolvedHost(host: string, resolve: Resolve): Promise<UrlCheck> {
  const name = normalizeHost(host);
  const nameCheck = checkHostName(name);
  if (!nameCheck.ok) return nameCheck;
  if (isIpLiteral(name)) return OK; // 위에서 이미 사설인지 봤다

  let addresses: readonly string[];
  try {
    addresses = await resolve(name);
  } catch {
    return no('resolve-failed');
  }
  if (addresses.length === 0) return no('resolve-failed');
  if (addresses.some((ip) => isPrivateAddress(ip))) return no('private-address');
  return OK;
}

/** 내부망·루프백·링크 로컬 등 밖으로 나가지 않는 IP인가. IP 모양이 아니면 참 */
export function isPrivateAddress(ip: string): boolean {
  const text = ip.trim().toLowerCase().replace(/^\[(.*)\]$/, '$1');
  const v4 = parseIpv4(text);
  if (v4) return isPrivateV4(v4);
  const v6 = parseIpv6(text);
  if (v6) return isPrivateV6(v6);
  return true;
}

// ── 호스트 ──

function normalizeHost(host: string): string {
  return host.trim().toLowerCase().replace(/\.$/, '');
}

function isIpLiteral(host: string): boolean {
  return host.startsWith('[') || parseIpv4(host) !== null;
}

function checkHostName(host: string): UrlCheck {
  if (host === '') return no('bad-url');
  if (isIpLiteral(host)) return isPrivateAddress(host) ? no('private-address') : OK;
  // 점이 없는 이름은 내부망 기기 이름이다
  if (!host.includes('.')) return no('private-address');
  if (INTERNAL_HOST_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`))) return no('private-address');
  if (LOGIN_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) return no('blocked-host');
  const first = host.split('.')[0] ?? '';
  if (LOGIN_HOST_FIRST_LABELS.includes(first)) return no('blocked-host');
  return OK;
}

// ── 경로 ──

/** 퍼센트 인코딩을 더 풀 것이 없을 때까지 푼다. 풀 수 없으면 null */
function decodePath(path: string): string | null {
  let current = path;
  for (let i = 0; i < 5; i++) {
    let next: string;
    try {
      next = decodeURIComponent(current);
    } catch {
      return null;
    }
    if (next === current) return current.toLowerCase();
    current = next;
  }
  return null; // 다섯 번 넘게 감싼 주소는 판단하지 않는다
}

/** 경로를 영문·숫자 마디로 나눈다 */
function tokensOf(path: string): string[] {
  return path.split(/[^a-z0-9]+/).filter((t) => t !== '');
}

function hasSubstring(path: string, words: readonly string[]): boolean {
  return words.some((w) => path.includes(w));
}

function hasTokenPrefix(path: string, prefixes: readonly string[]): boolean {
  return tokensOf(path).some((t) => prefixes.some((p) => t.startsWith(p)));
}

function isFinalStepDecoded(path: string, strict: boolean): boolean {
  if (hasSubstring(path, FINAL_STEP_PATH_SUBSTRINGS)) return true;
  return !strict && hasTokenPrefix(path, FINAL_STEP_PATH_TOKEN_PREFIXES);
}

/** 풀어 둔 경로의 뜻. 더 조심할 쪽부터 본다 */
function classifyPath(path: string, strict: boolean): PathClass | null {
  if (isFinalStepDecoded(path, strict)) return 'final-step';
  if (hasSubstring(path, LOGOUT_PATH_SUBSTRINGS)) return 'logout';
  if (hasSubstring(path, SIGNUP_PATH_SUBSTRINGS) || hasTokenPrefix(path, SIGNUP_PATH_TOKEN_PREFIXES)) return 'signup';
  if (hasSubstring(path, LOGIN_PATH_SUBSTRINGS)) return 'login';
  return null;
}

// ── IP ──

function parseIpv4(text: string): [number, number, number, number] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(text);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  if (parts.some((n) => n > 255)) return null;
  return parts as [number, number, number, number];
}

function isPrivateV4([a, b, c]: [number, number, number, number]): boolean {
  return (
    a === 0 || // 이 망(0.0.0.0 포함)
    a === 10 || // 사설
    (a === 100 && b >= 64 && b <= 127) || // 통신사 공유 망
    a === 127 || // 루프백
    (a === 169 && b === 254) || // 링크 로컬(클라우드 메타데이터 포함)
    (a === 172 && b >= 16 && b <= 31) || // 사설
    (a === 192 && b === 0 && (c === 0 || c === 2)) || // 예약, 문서용
    (a === 192 && b === 168) || // 사설
    (a === 198 && (b === 18 || b === 19)) || // 성능 시험용
    (a === 198 && b === 51 && c === 100) || // 문서용
    (a === 203 && b === 0 && c === 113) || // 문서용
    a >= 224 // 멀티캐스트, 예약, 방송
  );
}

/** IPv6 글을 16비트 여덟 칸으로. 모양이 틀리면 null */
function parseIpv6(text: string): number[] | null {
  let s = text.split('%')[0] ?? ''; // 영역 표시(%eth0)는 뗀다
  if (!s.includes(':')) return null;

  // 끝에 IPv4가 붙은 모양(::ffff:1.2.3.4)은 16진수 두 칸으로 바꾼다
  const lastColon = s.lastIndexOf(':');
  const tail = s.slice(lastColon + 1);
  if (tail.includes('.')) {
    const v4 = parseIpv4(tail);
    if (!v4) return null;
    const hi = ((v4[0] << 8) | v4[1]).toString(16);
    const lo = ((v4[2] << 8) | v4[3]).toString(16);
    s = `${s.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const halves = s.split('::');
  if (halves.length > 2) return null;
  const toGroups = (part: string): number[] | null => {
    if (part === '') return [];
    const groups = part.split(':');
    if (groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
    return groups.map((g) => parseInt(g, 16));
  };
  const head = toGroups(halves[0] ?? '');
  if (!head) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;
  const rest = toGroups(halves[1] ?? '');
  if (!rest || head.length + rest.length > 7) return null;
  return [...head, ...new Array<number>(8 - head.length - rest.length).fill(0), ...rest];
}

function isPrivateV6(g: number[]): boolean {
  const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0, g7 = 0] = g;
  const embedded = (): [number, number, number, number] => [g6 >> 8, g6 & 0xff, g7 >> 8, g7 & 0xff];
  const zeroTo = (n: number) => g.slice(0, n).every((x) => x === 0);

  if (zeroTo(5) && g5 === 0xffff) return isPrivateV4(embedded()); // IPv4 대응 주소
  if (zeroTo(6)) return isPrivateV4(embedded()); // ::, ::1, 옛 IPv4 호환 주소
  if (g0 === 0x64 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
    return isPrivateV4(embedded()); // NAT64
  }
  if (g0 === 0x64 && g1 === 0xff9b && g2 === 1) return true; // 지역용 NAT64(64:ff9b:1::/48). 내부망으로 이어진다
  if (g0 === 0x100 && g1 === 0 && g2 === 0 && g3 === 0) return true; // 버리는 주소(100::/64)
  if (g0 === 0x2002) return isPrivateV4([g1 >> 8, g1 & 0xff, g2 >> 8, g2 & 0xff]); // 6to4
  if ((g0 & 0xfe00) === 0xfc00) return true; // 고유 로컬(사설)
  if ((g0 & 0xffc0) === 0xfe80) return true; // 링크 로컬
  if ((g0 & 0xffc0) === 0xfec0) return true; // 옛 사이트 로컬
  if ((g0 & 0xff00) === 0xff00) return true; // 멀티캐스트
  if (g0 === 0x2001 && g1 === 0x0db8) return true; // 문서용
  return false;
}
