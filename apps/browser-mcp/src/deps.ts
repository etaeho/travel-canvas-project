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

export interface TestDeps {
  /** 가짜 사이트. 주면 바깥으로 나가지 않는다 */
  routes?: RouteTable;
  /** 쿠키에 따라 답하는 가짜 사이트. 주면 routes보다 먼저 보고, 바깥으로 나가지 않는다 */
  siteHandler?: FakeSiteHandler;
  /** 가짜 이름 풀이 */
  resolve?: Resolve;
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
