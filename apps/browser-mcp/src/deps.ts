// 시험에서만 코드로 넣는 것(05의 2-1절 TestDeps). 인자·환경 변수로는 받지 않는다.
import type { Resolve, RouteResponse, RouteTable } from '@needed/browser-core';

/** 가짜 사이트 처리 함수가 받는 요청. 머리글 이름은 소문자다 */
export interface FakeSiteRequest {
  url: string;
  method: string;
  headers: Readonly<Record<string, string>>;
}

/** 쿠키·요청 방식에 따라 답하는 가짜 사이트. null이면 대응표에 없는 주소다(끊는다) */
export type FakeSiteHandler = (request: FakeSiteRequest) => RouteResponse | null;

/** 가짜 웹소켓 서버가 받는 연결 요청 */
export interface FakeSocketRequest {
  url: string;
  protocols: readonly string[];
}

/** 가짜 웹소켓 서버 하나. send로 페이지에 글을 보낸다 */
export interface FakeSocket {
  /** 열린 직후 */
  onOpen?(send: (message: string | Buffer) => void): void;
  /** 페이지가 보낸 글(다른 사이트로 흘려보내기 검사를 통과한 것만) */
  onMessage(message: string | Buffer, send: (message: string | Buffer) => void): void;
}

/** 가짜 웹소켓 서버. null이면 없는 주소다(끊는다) */
export type FakeSocketHandler = (request: FakeSocketRequest) => FakeSocket | null;

/** 요청 하나를 처리한 결과. 시험이 요청 수를 센다 */
export interface RequestEvent {
  url: string;
  method: string;
  resourceType: string;
  /** fulfilled: 가짜 사이트가 답함, continued: 바깥에서 가져옴, aborted: 끊음 */
  outcome: 'fulfilled' | 'continued' | 'aborted';
  /** 끊은 까닭 */
  why?: string;
}

/** 바깥 네트워크로 보내는 요청 하나. 넘기기는 따라가지 않는다 */
export interface UpstreamRequest {
  url: string;
  method: string;
  headers: Readonly<Record<string, string>>;
  body: Buffer | null;
  /** 이름 풀이로 검사를 마친 IP. 이 주소로만 잇는다 */
  address: string;
}

/** 바깥에서 받은 응답. 머리글은 받은 순서대로(Set-Cookie가 여럿일 수 있다) */
export interface UpstreamResponse {
  status: number;
  headers: [string, string][];
  body: Buffer;
}

/** 바깥 가져오기. 기본은 검사한 IP로만 잇는 가져오기다 */
export type UpstreamFetch = (request: UpstreamRequest) => Promise<UpstreamResponse>;

export interface TestDeps {
  /** 가짜 사이트. 주면 바깥으로 나가지 않는다 */
  routes?: RouteTable;
  /** 쿠키에 따라 답하는 가짜 사이트. 주면 routes보다 먼저 보고, 바깥으로 나가지 않는다 */
  siteHandler?: FakeSiteHandler;
  /** 가짜 웹소켓 서버. 가짜 사이트 모드에서 쓴다. 없으면 가짜 사이트 모드의 웹소켓은 모두 끊는다 */
  socketHandler?: FakeSocketHandler;
  /** 가짜 이름 풀이 */
  resolve?: Resolve;
  /**
   * 내부망 IP 판단을 바꾼다. 127.0.0.1에 띄운 시험 서버를 바깥 주소처럼 쓰려고 넣는다.
   * 주소 글자 검사(classifyUrl)는 바꾸지 않는다. 이름을 푼 IP와 이은 상대 주소에만 쓴다(웹소켓도 같다).
   * 실행 진입점(index.ts)과 인자·환경 변수로는 넣을 수 없다(test/override.test.ts)
   */
  isPrivateAddress?: (ip: string) => boolean;
  /** 바깥 네트워크 모드의 가져오기를 바꾼다. 가짜 사이트(routes, siteHandler)가 없을 때만 쓴다 */
  upstream?: UpstreamFetch;
  /** 가짜 시계 */
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  askTimeoutMs?: number;
  /** 요청을 처리할 때마다 부른다 */
  onRequest?: (event: RequestEvent) => void;
  /**
   * 사람이 쓰는 중에 뜬 알림 창(alert·confirm)을 사람에게 둘지. 기본은 창이 보이면 둔다.
   * 창 숨김 시험에서 창이 보이는 모드의 처리를 보려고 넣는다
   */
  dialogsToUser?: boolean;
  /** Chromium 실행 파일. 브라우저가 없을 때의 안내를 시험한다 */
  executablePath?: string;
}
