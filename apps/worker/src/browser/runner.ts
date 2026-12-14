// 브라우저 실행기 경계(04의 6-5절).
// 브라우저를 어디서 돌리든 탐색 루프가 바뀌지 않게 이 경계 뒤에 둔다.
// 주소 검사, 차단 감지, 속도 제한, 근거 검사는 이 경계 밖 서버 코드가 한다.
// 다만 문서 요청마다 부르는 주소 검사(setNavigationGuard)는 실행기가 지킨다.

/**
 * 실행기가 하는 동작. 검사를 통과한 것만 들어온다.
 * 지금은 주소 열기와 읽기뿐이다. 누르기·입력 등은 WT09에서 더한다.
 */
export type BrowserAction =
  | { kind: 'navigate'; url: string }
  | { kind: 'read' };

/** 동작 하나를 실행한 날것의 결과. 차단 판단은 하지 않는다 */
export interface RawActionResult {
  /** 동작 뒤 페이지 주소 */
  url: string;
  /** 마지막 문서 응답 코드. 모르면 null */
  status: number | null;
  /** 페이지 HTML. 차단 감지에 쓴다 */
  html: string;
  /** 보이는 글. 'read'일 때만 */
  text?: string;
  /** 주소 검사로 끊은 문서 요청. 지난 동작 뒤 페이지가 스스로 가려던 것도 들어간다 */
  blockedNavigations: string[];
  /** 막은 내려받기 주소 */
  blockedDownloads: string[];
  /** 실행 중 오류. 없으면 null */
  error: string | null;
}

/** 문서 요청마다 부른다. false면 끊는다 */
export type NavigationGuard = (url: string) => boolean | Promise<boolean>;

export interface BrowserRunner {
  /** AI 하나에 문맥 하나. 쿠키·저장소가 다른 문맥과 섞이지 않는다 */
  openContext(opts: { agentId: string; signal: AbortSignal }): Promise<BrowserContextHandle>;
  close(): Promise<void>;
}

export interface BrowserContextHandle {
  readonly agentId: string;
  /** 검사를 통과한 동작만 들어온다 */
  perform(action: BrowserAction): Promise<RawActionResult>;
  /** 서버가 근거 검사에 쓰는 보이는 글 */
  visibleText(): Promise<{ url: string; text: string; status: number | null }>;
  /** 작업 화면용 작은 사진. JPEG */
  thumbnail(): Promise<Uint8Array>;
  /** 문서 요청마다 부른다. false면 끊는다 */
  setNavigationGuard(guard: NavigationGuard): void;
  close(): Promise<void>;
}

/** 시험용 저장 페이지 응답. 이것을 주면 실행기는 바깥 네트워크로 나가지 않는다 */
export interface RouteResponse {
  status: number;
  headers: Record<string, string>;
  body: string | Uint8Array;
}

export type RouteTable = Readonly<Record<string, RouteResponse>>;

/** 요청 하나를 어떻게 처리했는지. 시험에서 바깥 요청 수를 센다 */
export interface RequestEvent {
  url: string;
  resourceType: string;
  /** fulfilled: 저장 페이지로 답함. aborted: 끊음. continued: 바깥으로 보냄 */
  outcome: 'fulfilled' | 'aborted' | 'continued';
}

export class ContextClosedError extends Error {
  constructor() {
    super('브라우저 문맥이 닫혔습니다');
    this.name = 'ContextClosedError';
  }
}

/** 작은 사진의 폭(04의 4절) */
export const THUMBNAIL_WIDTH = 320;
export const THUMBNAIL_QUALITY = 60;
/** 페이지 하나 여는 시간 상한(04의 7절) */
export const NAVIGATION_TIMEOUT_MS = 20_000;
/** 창 크기(04의 6절) */
export const VIEWPORT = { width: 1280, height: 800 } as const;
