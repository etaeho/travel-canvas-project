// AI 공간(05의 2-2절). 공간 하나 = 창 하나 = 페이지 하나(팝업이면 팝업).
import type { Dialog, Page } from 'playwright';
import { containsToken, distinctiveTokens, siteOf } from '@needed/browser-core';
import type { LimitReason, NetworkGuard } from './network';

export type SpaceState = 'open' | 'closed-by-user' | 'closed';

export interface ElementFingerprint {
  tag: string;
  text: string;
  name: string | null;
  id: string | null;
  type: string | null;
}

/** 동작 하나의 시간(이동 기다림 포함, 04의 10절) */
export const ACTION_TIMEOUT_MS = 30_000;

/**
 * AI 동작이 끝난 뒤에도 마지막 단계 요청을 지켜보는 시간(검수 지적 5).
 * 페이지가 setTimeout으로 늦게 보내는 결제 요청을 막는다. 사람이 창에서 직접 누르거나 치면 바로 끝난다.
 */
export const FINAL_STEP_WATCH_MS = 10_000;

export interface SpaceInit {
  id: string;
  name: string;
  page: Page;
  guard: NetworkGuard;
  now: () => number;
  /** 사용자가 창을 닫았다 */
  onClosedByUser?: (space: Space) => void;
  /** AI 동작이 아닐 때 뜬 알림 창을 사람에게 둔다(창이 보일 때). 아니면 닫는다 */
  dialogsToUser?: boolean;
}

/** 공간마다 기억하는 read_page 값의 수. 넘으면 오래된 것부터 잊는다 */
export const MAX_SEEN_TOKENS = 5_000;

/** 알림 창이 아직 열려 있는지 볼 때 기다리는 시간 */
const DIALOG_PROBE_MS = 500;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class Space {
  readonly id: string;
  readonly name: string;
  state: SpaceState = 'open';
  /** 지금 페이지(팝업이면 팝업) */
  page: Page;
  /** 처음 연 페이지 */
  readonly rootPage: Page;
  readonly createdAt: number;
  lastUsedAt: number;
  /** AI 동작이 도는 중인가. 마지막 단계 요청 검사와 사이트 간격에 쓴다 */
  aiActing = false;
  /** 마지막 read_page의 요소 지문. 요소 번호 → 지문 */
  refs: { url: string; items: Map<string, ElementFingerprint> } | null = null;
  /** 이번 AI 동작은 GET이 아닌 요청을 모두 마지막 단계로 본다(글자 없는 아이콘 버튼을 누름) */
  strictNonGet = false;
  /** AI 동작 중 끊은 마지막 단계 요청. 동작 결과에 넣고 비운다 */
  finalStepHits: string[] = [];
  /** AI 동작이 끝난 뒤 마지막 단계 요청을 지켜보는 끝 시각 */
  finalWatchUntil = 0;
  /** 마지막 AI 동작이 끝난 뒤 사람이 창에서 누르거나 쳤다 */
  humanInputSinceAction = false;
  /** AI 동작이 끝난 뒤 지켜보는 동안 끊은 마지막 단계 요청. 다음 도구 결과에 넣고 비운다 */
  lateFinalStepHits: string[] = [];
  /** 다른 사이트에서 읽은 값이 들어 있어 버린 웹소켓 글의 주소. 다음 도구 결과에 넣고 비운다 */
  socketDataHits: string[] = [];
  /** read_page가 준 눈에 띄는 값 → 그 값이 나온 사이트들(검수 지적 7) */
  private readonly seenTokens = new Map<string, Set<string>>();
  /** 같은 동작이 거부된 횟수(03의 5절) */
  repeatedRefusals: { key: string; count: number } | null = null;
  /** AI 동작 중 사이트 간격·하루 한도·쉬는 사이트로 끊은 이동 */
  limitHits: { url: string; reason: LimitReason }[] = [];
  /** 받지 않은 내려받기 주소 */
  downloadHits: string[] = [];
  /** AI 동작 중 요청 검사가 끊은 탭 이동(내부망, 넘기기, 대응표 없음) */
  navBlocks: { url: string; why: string }[] = [];
  /** 마지막 탭 이동의 응답 코드. 모르면 null */
  lastStatus: number | null = null;
  /** ask_user가 사람 답을 기다리는 중이다. 그동안 이 공간에서 AI 동작을 하지 않는다 */
  asking = false;
  /** 사람에게 둔 알림 창. 열려 있는 동안 페이지 스크립트가 돌지 않는다 */
  pendingDialog: Dialog | null = null;

  private readonly guard: NetworkGuard;
  private readonly now: () => number;
  private readonly onClosedByUser: ((space: Space) => void) | undefined;
  private readonly dialogsToUser: boolean;
  /** 열린 페이지들. 맨 뒤가 지금 페이지다. 팝업이 닫히면 앞 페이지로 돌아간다 */
  private readonly stack: Page[] = [];

  constructor(init: SpaceInit) {
    this.id = init.id;
    this.name = init.name;
    this.page = init.page;
    this.rootPage = init.page;
    this.guard = init.guard;
    this.now = init.now;
    this.onClosedByUser = init.onClosedByUser;
    this.dialogsToUser = init.dialogsToUser ?? false;
    this.createdAt = init.now();
    this.lastUsedAt = this.createdAt;
    this.attach(init.page);
  }

  /** 이 공간의 페이지인가(팝업 포함) */
  owns(page: Page): boolean {
    return this.stack.includes(page);
  }

  private attach(page: Page): void {
    this.stack.push(page);
    // 웹소켓은 검사해서 잇는다. 걸기 전에 연 웹소켓은 문맥 처리가 끊는다
    void this.guard.routeSocketsOf(page).catch(() => {});
    page.setDefaultTimeout(ACTION_TIMEOUT_MS);
    page.setDefaultNavigationTimeout(ACTION_TIMEOUT_MS);
    // 팝업은 닫지 않고 이 공간의 지금 페이지로 삼는다(로그인 창이 팝업으로 뜨는 사이트)
    page.on('popup', (popup) => {
      if (this.state !== 'open') return;
      this.attach(popup);
      this.page = popup;
    });
    // 내려받기는 받지 않는다
    page.on('download', (download) => {
      this.downloadHits.push(download.url());
      void download.cancel().catch(() => {});
    });
    // 파일 고르기 창은 듣기만 하고 파일을 넣지 않는다. 듣는 동안 창이 뜨지 않는다
    page.on('filechooser', () => {});
    // 알림 창. AI 동작 중에 뜬 창은 닫는다(확인을 누르지 않는다. confirm이면 취소다).
    // 사람이 쓰는 중에 뜬 창은 창이 보일 때 사람에게 둔다. 창이 숨겨져 있으면 볼 사람이 없어 닫는다.
    page.on('dialog', (dialog) => {
      if (this.aiActing || !this.dialogsToUser || this.state !== 'open') {
        void dialog.dismiss().catch(() => {});
        return;
      }
      this.pendingDialog = dialog;
    });
    page.on('close', () => this.onPageClosed(page));
    page.on('response', (response) => {
      try {
        const request = response.request();
        if (request.isNavigationRequest() && request.frame() === page.mainFrame()) this.lastStatus = response.status();
      } catch {
        // 닫히는 중
      }
    });
  }

  private onPageClosed(page: Page): void {
    const at = this.stack.indexOf(page);
    if (at >= 0) this.stack.splice(at, 1);
    if (this.state !== 'open') return;
    if (page === this.rootPage) {
      this.markClosed('closed-by-user');
      this.onClosedByUser?.(this);
      return;
    }
    // 팝업이 닫히면 앞 페이지로 돌아간다
    const back = [...this.stack].reverse().find((p) => !p.isClosed());
    if (back) this.page = back;
  }

  /**
   * 사람에게 둔 알림 창이 아직 열려 있는가. 열려 있으면 페이지 스크립트가 멈춘다.
   * 사람이 창에서 답했는지는 알 수 없어, 짧은 스크립트가 도는지로 본다.
   */
  async dialogOpen(): Promise<boolean> {
    if (!this.pendingDialog) return false;
    const page = this.pendingDialog.page() ?? this.page;
    if (page.isClosed()) {
      this.pendingDialog = null;
      return false;
    }
    const ran = await Promise.race([
      page.evaluate('1').then(
        () => true,
        () => true,
      ),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), DIALOG_PROBE_MS)),
    ]);
    if (ran) this.pendingDialog = null;
    return !ran;
  }

  /** read_page가 준 글에서 눈에 띄는 값을 고르고, 나온 사이트와 함께 기억한다 */
  rememberTokens(url: string, texts: readonly string[]): void {
    let site: string;
    try {
      site = siteOf(new URL(url).hostname);
    } catch {
      return;
    }
    for (const text of texts) {
      for (const token of distinctiveTokens(text)) {
        const sites = this.seenTokens.get(token) ?? new Set<string>();
        sites.add(site);
        this.seenTokens.delete(token);
        this.seenTokens.set(token, sites);
      }
    }
    while (this.seenTokens.size > MAX_SEEN_TOKENS) {
      const oldest = this.seenTokens.keys().next().value;
      if (oldest === undefined) break;
      this.seenTokens.delete(oldest);
    }
  }

  /**
   * 다른 사이트에서 읽은 값이 글에 들어 있는가. 들어 있으면 그 값.
   * targets: 글이 갈 사이트들(주소의 사이트, 폼을 보낼 사이트). 그 값이 이 사이트들에서도 나왔으면 괜찮다.
   */
  foreignToken(text: string, targetUrls: readonly string[]): string | null {
    const sites = new Set<string>();
    for (const url of targetUrls) {
      try {
        sites.add(siteOf(new URL(url).hostname));
      } catch {
        // 주소가 아니면 넘어간다
      }
    }
    const foreign = [...this.seenTokens].filter(([, from]) => [...sites].some((site) => !from.has(site))).map(([token]) => token);
    return containsToken(text, foreign);
  }

  markClosed(state: Exclude<SpaceState, 'open'>): void {
    if (this.state === 'open') this.state = state;
    this.aiActing = false;
    this.strictNonGet = false;
  }

  /** 열린 페이지 모두(닫을 때 쓴다) */
  pages(): Page[] {
    return [...this.stack];
  }

  touch(): void {
    this.lastUsedAt = this.now();
  }

  beginAiAction(options: { strictNonGet?: boolean } = {}): void {
    this.aiActing = true;
    this.strictNonGet = options.strictNonGet ?? false;
    this.finalStepHits = [];
    this.limitHits = [];
    this.navBlocks = [];
    this.downloadHits = [];
    this.touch();
  }

  /** 페이지가 가라앉기를 기다린 뒤 AI 동작 표시를 내린다. 창 제목에 이름을 다시 붙인다 */
  async endAiAction(): Promise<void> {
    try {
      await this.settle();
    } finally {
      // 지켜보기를 시작한다. 그 뒤 사람이 창에서 누르거나 치면 지켜보기가 끝난다
      this.humanInputSinceAction = false;
      this.finalWatchUntil = this.now() + FINAL_STEP_WATCH_MS;
      this.aiActing = false;
      this.strictNonGet = false;
      this.touch();
    }
    await this.applyTitle().catch(() => {});
  }

  /**
   * 이동이 있으면 끝날 때까지 기다린다. 이동 요청은 사이트 간격을 기다릴 수 있어
   * 그동안은 옛 페이지다. 요청 검사가 세는 처리 중 요청이 0이 될 때까지 본다.
   */
  async settle(timeoutMs = ACTION_TIMEOUT_MS): Promise<void> {
    await sleep(150);
    const until = Date.now() + timeoutMs;
    let waited = false;
    while (Date.now() < until && !this.page.isClosed() && this.guard.pendingNavigations(this.page) > 0) {
      waited = true;
      await sleep(50);
    }
    if (waited) await sleep(100);
    if (!this.page.isClosed()) await this.page.waitForLoadState('load', { timeout: timeoutMs }).catch(() => {});
  }

  /** 지금 주소. 넘기기를 직접 따라간 경우 실제 주소 */
  currentUrl(): string {
    return this.guard.finalUrlOf(this.page, this.page.url());
  }

  private get prefix(): string {
    return `[${this.name}] `;
  }

  /** 페이지 제목. 붙인 공간 이름은 뗀다 */
  async title(): Promise<string> {
    const title = await this.page.title();
    return title.startsWith(this.prefix) ? title.slice(this.prefix.length) : title;
  }

  /** 창 제목 앞에 공간 이름을 붙인다. 페이지가 제목을 바꿨으면 다시 붙인다 */
  async applyTitle(): Promise<void> {
    if (this.page.isClosed()) return;
    // 이 패키지의 tsconfig에는 DOM 타입이 없어 글로 넘긴다
    const prefix = JSON.stringify(this.prefix);
    await this.page.evaluate(`(() => { const p = ${prefix}; if (!document.title.startsWith(p)) document.title = p + document.title; })()`);
  }
}
