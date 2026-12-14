// 브라우저 실행기 경계(04의 6-5절).
// 브라우저를 어디서 돌리든 탐색 루프가 바뀌지 않게 이 경계 뒤에 둔다.
// 주소 검사, 차단 감지, 속도 제한, 근거 검사는 이 경계 밖 서버 코드가 한다.
// 다만 문서 요청마다 부르는 주소 검사(setNavigationGuard)는 실행기가 지킨다.

/**
 * 실행기가 하는 동작. 검사를 통과한 것만 들어온다.
 * Claude의 브라우저 도구 입력(actions.ts)을 동작 실행기가 이 모양으로 바꾼다.
 */
export type BrowserAction =
  | { kind: 'navigate'; url: string }
  | { kind: 'read' }
  /**
   * 화면 좌표(창 기준 CSS 픽셀)를 누른다.
   * submitsForm: 검색 폼의 보내기 버튼이다. 이때만 GET이 아닌 문서 요청(POST 검색)을 허용한다
   */
  | { kind: 'click'; x: number; y: number; submitsForm?: boolean }
  /** 초점이 있는 칸에 글자를 친다. 줄바꿈은 Enter다. submitsForm은 click과 같다 */
  | { kind: 'type'; text: string; submitsForm?: boolean }
  /** 키 하나를 누른다. 지금은 검색창의 Enter만 들어온다. submitsForm은 click과 같다 */
  | { kind: 'key'; key: 'Enter'; submitsForm?: boolean }
  /** Claude에게 돌려줄 화면 사진. 저장하지 않는다 */
  | { kind: 'screenshot' };

/** 폼 안의 입력 칸. 검색 폼인지 서버가 판단하는 데 쓴다 */
export interface InputInfo {
  tag: string;
  type: string | null;
  role: string | null;
  name: string | null;
  id: string | null;
  placeholder: string | null;
  autocomplete: string | null;
  ariaLabel: string | null;
}

export interface FormInfo {
  role: string | null;
  action: string | null;
  method: string;
  inputs: InputInfo[];
}

/** 누를 수 있는 요소 하나. 서버 코드가 읽는다(AI의 자바스크립트 실행과 다르다) */
export interface ElementInfo extends InputInfo {
  /** 이 페이지에서 붙인 번호. 예: 'ref_3'. 목록에 없으면 null */
  ref: string | null;
  /** 보이는 글자. 200자까지 */
  text: string;
  /** value 속성(버튼 글자 등). 입력한 값은 읽지 않는다 */
  value: string | null;
  title: string | null;
  href: string | null;
  /** 요소 가운데 좌표 */
  x: number;
  y: number;
  form: FormInfo | null;
}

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
  /** 화면 사진(JPEG). 'screenshot'일 때만 */
  image?: Uint8Array;
  /** 주소 검사로 끊은 문서 요청. 지난 동작 뒤 페이지가 스스로 가려던 것도 들어간다 */
  blockedNavigations: string[];
  /** 막은 내려받기 주소 */
  blockedDownloads: string[];
  /** 실행 중 오류. 없으면 null */
  error: string | null;
}

/** 문서 요청 하나의 사정. 속도 제한을 어디서 셀지 정하는 데 쓴다 */
export interface NavigationInfo {
  /** 이 문맥의 탭 자체가 옮겨 가는 요청인가(틀 안의 문서가 아니다) */
  mainFrame: boolean;
  /** 3xx로 넘겨진 요청이면 넘긴 주소. 처음 요청이면 null */
  redirectFrom: string | null;
}

/** 문서 요청마다 부른다. 3xx로 넘긴 곳마다 다시 부른다. false면 끊는다 */
export type NavigationGuard = (url: string, info?: NavigationInfo) => boolean | Promise<boolean>;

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
  /** 지금 페이지에서 누를 수 있는 요소 목록 */
  elements(): Promise<ElementInfo[]>;
  /** 그 좌표의 요소. 없으면 null */
  elementAt(x: number, y: number): Promise<ElementInfo | null>;
  /** 초점이 있는 요소. 없으면 null */
  focusedElement(): Promise<ElementInfo | null>;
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
