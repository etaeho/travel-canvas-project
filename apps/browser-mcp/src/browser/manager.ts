// 브라우저 관리자(04의 5절, 05의 4-9절).
// 영구 프로필로 Chromium을 띄우고 AI 공간(창)을 열고 닫는다.
// 브라우저는 처음 openSpace에서 띄운다. 잠금은 그때 잡고 shutdown에서 푼다.
// 브라우저 정보를 꾸미지 않는다. 자동화 표시를 지우는 인자를 넣지 않는다.
// 바깥 프록시는 쓰지 않는다. 브라우저는 우리가 띄운 막는 프록시로만 나갈 수 있고, 그 프록시는 모두 거절한다(D17, G15).
import { mkdirSync } from 'node:fs';
import { chromium, type BrowserContext } from 'playwright';
import { createRateLimiter, type RateLimiter } from '@needed/browser-core';
import type { Config } from '../config';
import type { TestDeps } from '../deps';
import { acquireProfileLock, type ProfileLock } from '../lock';
import { ToolError } from '../types';
import { HUMAN_INPUT_BINDING, PAGE_MEMORY_JS } from '../page/scripts';
import { lockdownArgs, startBlockingProxy, type BlockingProxy } from './blocking-proxy';
import { installNetworkGuard, type NetworkGuard } from './network';
import { Space, type SpaceState } from './space';

/** 창을 숨길 때의 창 크기 */
const HEADLESS_VIEWPORT = { width: 1280, height: 800 };

/** space_cleanup의 기본 기준(05의 8절) */
export const DEFAULT_IDLE_MINUTES = 30;

export interface SpaceSummary {
  id: string;
  name: string;
  state: SpaceState;
  url: string;
  createdAt: number;
  lastUsedAt: number;
}

export interface BrowserManager {
  /** 공간을 연다. 상한이면 ToolError('space-limit') */
  openSpace(options?: { name?: string }): Promise<Space>;
  /** 공간 목록. 사용자가 닫은 공간은 한 번 보이고 지운다 */
  listSpaces(): SpaceSummary[];
  /** 공간. 사용자가 닫은 공간도 준다(window-closed를 알리려고) */
  getSpace(id: string): Space | undefined;
  /** 공간을 닫는다. 열린 공간이 0이면 브라우저를 닫는다. 잠금은 둔다 */
  closeSpace(id: string): Promise<boolean>;
  /** 오래 안 쓴 공간(또는 모두)을 닫는다. 닫은 공간 번호 */
  cleanup(options?: { idleMinutes?: number; all?: boolean }): Promise<string[]>;
  /** 문맥을 닫고(쿠키 저장) 잠금을 푼다 */
  shutdown(): Promise<void>;
  readonly limiter: RateLimiter;
  /** 지금 브라우저 문맥. 띄우지 않았으면 null */
  context(): BrowserContext | null;
  lockHeld(): boolean;
}

/** Playwright 띄우기 오류를 이유 코드로 */
function launchError(error: unknown): ToolError {
  const message = error instanceof Error ? error.message : String(error);
  if (/Executable doesn't exist|browserType\.launch.*ENOENT|Failed to launch.*ENOENT|spawn .* ENOENT/i.test(message)) {
    return new ToolError('browser-not-installed', '브라우저(Chromium)가 설치되어 있지 않습니다. `npx playwright install chromium`을 한 번 실행해 주세요.');
  }
  if (/DISPLAY|XServer|X server/i.test(message)) {
    return new ToolError('no-display', '창을 띄울 화면이 없습니다. 화면이 없는 컴퓨터에서는 --headless로만 돌 수 있습니다.');
  }
  return new ToolError('internal', `브라우저를 띄우지 못했습니다: ${message.split('\n')[0] ?? message}`);
}

export function createBrowserManager(config: Config, deps: TestDeps = {}): BrowserManager {
  const now = deps.now ?? Date.now;
  const limiter = createRateLimiter({
    minIntervalMs: config.minIntervalMs,
    dailyPerHost: config.dailyPerSite,
    now,
    ...(deps.sleep ? { sleep: deps.sleep } : {}),
  });
  const spaces = new Map<string, Space>();
  let nextId = 1;
  let lock: ProfileLock | null = null;
  let context: BrowserContext | null = null;
  let guard: NetworkGuard | null = null;
  /** 지금 브라우저의 막는 프록시. 문맥과 함께 닫는다 */
  let proxy: BlockingProxy | null = null;
  let launching: Promise<BrowserContext> | null = null;
  /** 띄울 때 생긴 빈 페이지. 첫 공간이 쓴다 */
  let spare: import('playwright').Page | null = null;
  /** 우리가 문맥을 닫는 중이다(사용자가 닫은 것이 아니다) */
  let closingOurselves = false;
  let shutDown = false;

  const openSpaces = () => [...spaces.values()].filter((s) => s.state === 'open');

  const spaceOf = (page: import('playwright').Page) => openSpaces().find((s) => s.owns(page)) ?? null;

  async function launch(): Promise<BrowserContext> {
    lock ??= acquireProfileLock(config.lockFile);
    mkdirSync(config.profileDir, { recursive: true, mode: 0o700 });
    // route를 거치지 않는 연결(워커 웹소켓, 공유 워커 fetch, 미리 잇기)은 이 프록시로만 나가고 모두 거절된다
    const ownProxy = await startBlockingProxy((event) => deps.onRequest?.(event));
    let ctx: BrowserContext;
    try {
      ctx = await chromium.launchPersistentContext(config.profileDir, {
        headless: config.headless,
        viewport: config.headless ? HEADLESS_VIEWPORT : null,
        acceptDownloads: false,
        locale: 'ko-KR',
        // 서비스 워커는 요청 가로채기를 거치지 않고 요청을 보낼 수 있다
        serviceWorkers: 'block',
        args: lockdownArgs(ownProxy.server),
        ...(deps.executablePath ? { executablePath: deps.executablePath } : {}),
      });
    } catch (error) {
      await ownProxy.close();
      throw launchError(error);
    }
    try {
      // 사람이 창에서 누르거나 치면 알린다. AI 동작 중의 입력은 AI의 것이라 세지 않는다
      await ctx.exposeBinding(HUMAN_INPUT_BINDING, (source) => {
        const space = source.page ? spaceOf(source.page) : null;
        if (space && !space.aiActing) space.humanInputSinceAction = true;
      });
      // 한 번이라도 비밀번호 칸이었던 칸을 기억하고, 사람 입력 바인딩을 숨긴다
      await ctx.addInitScript(PAGE_MEMORY_JS);
      guard = await installNetworkGuard(ctx, {
        ...(deps.routes ? { routes: deps.routes } : {}),
        ...(deps.siteHandler ? { siteHandler: deps.siteHandler } : {}),
        ...(deps.socketHandler ? { socketHandler: deps.socketHandler } : {}),
        ...(deps.resolve ? { resolve: deps.resolve } : {}),
        ...(deps.onRequest ? { onRequest: deps.onRequest } : {}),
        ...(deps.upstream ? { upstream: deps.upstream } : {}),
        ...(deps.isPrivateAddress ? { isPrivateAddress: deps.isPrivateAddress } : {}),
        limiter,
        now,
        isAiActing: (page) => spaceOf(page)?.aiActing ?? false,
        isStrictAction: (page) => spaceOf(page)?.strictNonGet ?? false,
        watchFinalStep: (page) => {
          const space = spaceOf(page);
          if (!space || space.aiActing || now() >= space.finalWatchUntil) return false;
          return !space.humanInputSinceAction;
        },
        onFinalStepHit: (page, url) => {
          const space = spaceOf(page);
          if (!space) return;
          if (space.aiActing) space.finalStepHits.push(url);
          else space.lateFinalStepHits.push(url);
        },
        onLimited: (page, url, reason) => spaceOf(page)?.limitHits.push({ url, reason }),
        // 웹소켓으로 다른 사이트에서 읽은 값을 보내면 그 글을 버리고 다음 도구 결과로 알린다
        allowSocketFrame: (page, url, text) => {
          const space = spaceOf(page);
          if (!space) return false;
          if (space.foreignToken(text, [url]) === null) return true;
          space.socketDataHits.push(url);
          return false;
        },
        onBlocked: (page, url, why) => {
          const space = spaceOf(page);
          if (space?.aiActing) space.navBlocks.push({ url, why });
        },
      });
    } catch (error) {
      await ctx.close().catch(() => {});
      await ownProxy.close();
      throw error;
    }
    ctx.on('close', () => {
      void ownProxy.close();
      if (context !== ctx) return;
      context = null;
      guard = null;
      spare = null;
      proxy = null;
      if (closingOurselves) return;
      // 사용자가 브라우저 전체를 닫았다. 다음 openSpace에서 다시 띄운다
      for (const space of openSpaces()) space.markClosed('closed-by-user');
    });
    spare = ctx.pages().find((p) => p.url() === 'about:blank') ?? null;
    context = ctx;
    proxy = ownProxy;
    return ctx;
  }

  async function ensureContext(): Promise<BrowserContext> {
    if (shutDown) throw new ToolError('internal', '서버가 끝나는 중입니다.');
    if (context) return context;
    launching ??= launch().finally(() => {
      launching = null;
    });
    return launching;
  }

  async function closeContext(): Promise<void> {
    const ctx = context;
    if (!ctx) return;
    closingOurselves = true;
    try {
      await ctx.close().catch(() => {});
    } finally {
      closingOurselves = false;
      context = null;
      guard = null;
      spare = null;
      await proxy?.close();
      proxy = null;
    }
  }

  async function closeOne(space: Space): Promise<void> {
    space.markClosed('closed');
    spaces.delete(space.id);
    for (const page of space.pages().reverse()) await page.close().catch(() => {});
  }

  return {
    limiter,

    async openSpace(options = {}) {
      if (openSpaces().length >= config.maxSpaces) {
        throw new ToolError('space-limit', `공간은 ${config.maxSpaces}개까지 열 수 있습니다.`);
      }
      const ctx = await ensureContext();
      const page = spare && !spare.isClosed() ? spare : await ctx.newPage();
      spare = null;
      const id = `s${nextId++}`;
      const space = new Space({
        id,
        name: options.name?.trim() || id,
        page,
        guard: guard!,
        now,
        dialogsToUser: deps.dialogsToUser ?? !config.headless,
      });
      spaces.set(id, space);
      await space.applyTitle().catch(() => {});
      return space;
    },

    listSpaces() {
      const out: SpaceSummary[] = [];
      for (const space of [...spaces.values()]) {
        out.push({
          id: space.id,
          name: space.name,
          state: space.state,
          url: space.state === 'open' ? space.currentUrl() : '',
          createdAt: space.createdAt,
          lastUsedAt: space.lastUsedAt,
        });
        // 사용자가 닫은 공간은 한 번 알리고 지운다
        if (space.state !== 'open') spaces.delete(space.id);
      }
      return out;
    },

    getSpace(id) {
      return spaces.get(id);
    },

    async closeSpace(id) {
      const space = spaces.get(id);
      if (!space) return false;
      if (space.state !== 'open') {
        spaces.delete(id);
        return false;
      }
      await closeOne(space);
      if (openSpaces().length === 0) await closeContext();
      return true;
    },

    async cleanup(options = {}) {
      const idleMs = (options.idleMinutes ?? DEFAULT_IDLE_MINUTES) * 60_000;
      const closed: string[] = [];
      for (const space of openSpaces()) {
        if (options.all || now() - space.lastUsedAt >= idleMs) {
          await closeOne(space);
          closed.push(space.id);
        }
      }
      if (openSpaces().length === 0) await closeContext();
      return closed;
    },

    async shutdown() {
      shutDown = true;
      if (launching) await launching.catch(() => {});
      for (const space of openSpaces()) space.markClosed('closed');
      await closeContext();
      lock?.release();
      lock = null;
    },

    context: () => context,
    lockHeld: () => lock !== null,
  };
}
