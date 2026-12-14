// 여행 묶음 저장소(SpaceStore). 04의 4절, 05의 4-6절 4~6단계.
// 묶음(spaceId)마다 장소별 최근 결과, AI 목록, 걸음, 작은 사진을 프로세스 메모리에 둔다.
// 서버가 다시 켜지면 사라진다. 페이지 원문, 원래 크기 사진, 쿠키는 두지 않는다.
// 짧은 보관은 같은 묶음 안에서만 찾는다(C12).
import { randomUUID } from 'node:crypto';
import type { AgentInfo, LookupRequest, LookupResult, LookupTask, Space, TrailStep } from '@needed/lookup';
import { kstIso } from './time';

/** 보관 기간(04의 4절). 마지막으로 쓴 때부터 센다 */
export const DEFAULT_TTL_MS = 24 * 3_600_000;
/** 묶음 하나의 사진 용량(05의 9절) */
export const DEFAULT_MAX_BYTES_PER_SPACE = 50 * 1024 * 1024;
const SHOT_DROPPED = ' (사진 지움)';

export interface SpaceStoreOptions {
  ttlMs?: number;
  maxBytesPerSpace?: number;
  /** 밀리초 시각 */
  now?: () => number;
}

export type ClearResult = { ok: true } | { ok: false; reason: 'busy' };

export interface SpaceStore {
  /** 최근 결과에 넣는다. 보고로 끝났으면 짧은 보관에도 넣는다 */
  putResult(result: LookupResult): void;
  /** 같은 묶음의 짧은 보관. 없거나 기간이 지났으면 null. 꺼낸 결과는 fromCache: true */
  findCached(spaceId: string, request: LookupRequest, tasks: readonly LookupTask[]): LookupResult | null;
  putAgent(spaceId: string, info: AgentInfo): void;
  putStep(spaceId: string, step: TrailStep): void;
  /** 사진을 맡고 번호를 준다. 한 장이 묶음 한도보다 크면 null */
  putShot(spaceId: string, agentId: string, jpeg: Uint8Array): string | null;
  getSpace(spaceId: string): Space | null;
  /** 그 AI의 걸음. seq 차례 */
  getTrail(spaceId: string, agentId: string): TrailStep[];
  getShot(spaceId: string, shotId: string): Uint8Array | null;
  /** 정리하기. 걸음과 사진을 지운다. 결과는 남긴다. 줄 서거나 일하는 AI가 있으면 거부 */
  clearTrail(spaceId: string): ClearResult;
  /** 기간이 지난 묶음과 짧은 보관을 지운다. 지운 묶음 수 */
  sweep(): number;
}

interface Shot {
  agentId: string;
  bytes: Uint8Array;
}

interface SpaceState {
  agents: Map<string, AgentInfo>;
  latest: Map<string, LookupResult>;
  cache: Map<string, { result: LookupResult; at: number }>;
  steps: Map<string, TrailStep[]>;
  /** 넣은 차례. 오래된 것부터 지운다 */
  shots: Map<string, Shot>;
  shotBytes: number;
  lastUsedAt: number;
}

/** 장소 열쇠: placeId 또는 이름|날짜 */
export function placeKey(request: LookupRequest): string {
  return request.placeId ?? `${request.place.name}|${request.date}`;
}

/**
 * 짧은 보관 열쇠: spaceId|장소 번호 또는 이름|날짜|할 일 목록(04의 4절).
 * 길찾기가 있으면 앞 장소와 이동 수단도 붙인다. 앞 장소가 다르면 길찾기 값이 다르기 때문이다.
 */
export function cacheKey(spaceId: string, request: LookupRequest, tasks: readonly LookupTask[]): string {
  const parts = [spaceId, request.placeId ?? request.place.name, request.date, [...new Set(tasks)].sort().join(',')];
  if (tasks.includes('route') && request.from) parts.push(`${request.from.name}>${request.from.mode}`);
  return parts.join('|');
}

export function createSpaceStore(options: SpaceStoreOptions = {}): SpaceStore {
  const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
  const maxBytes = options.maxBytesPerSpace ?? DEFAULT_MAX_BYTES_PER_SPACE;
  const now = options.now ?? Date.now;
  const spaces = new Map<string, SpaceState>();

  /** 기간이 지났으면 지우고 null */
  function live(spaceId: string): SpaceState | null {
    const s = spaces.get(spaceId);
    if (!s) return null;
    if (now() - s.lastUsedAt >= ttlMs) {
      spaces.delete(spaceId);
      return null;
    }
    s.lastUsedAt = now();
    return s;
  }

  function ensure(spaceId: string): SpaceState {
    const found = live(spaceId);
    if (found) return found;
    const s: SpaceState = {
      agents: new Map(),
      latest: new Map(),
      cache: new Map(),
      steps: new Map(),
      shots: new Map(),
      shotBytes: 0,
      lastUsedAt: now(),
    };
    spaces.set(spaceId, s);
    return s;
  }

  function dropShot(s: SpaceState, shotId: string) {
    const shot = s.shots.get(shotId);
    if (!shot) return;
    s.shots.delete(shotId);
    s.shotBytes -= shot.bytes.byteLength;
    for (const step of s.steps.get(shot.agentId) ?? []) {
      if (step.shotId === shotId) {
        step.shotId = null;
        if (!step.label.endsWith(SHOT_DROPPED)) step.label += SHOT_DROPPED;
      }
    }
  }

  return {
    putResult(result) {
      const s = ensure(result.spaceId);
      const copy = structuredClone(result);
      s.latest.set(placeKey(copy.request), copy);
      if (copy.endedBy === 'reported' && !copy.fromCache) {
        s.cache.set(cacheKey(copy.spaceId, copy.request, copy.tasks), { result: copy, at: now() });
      }
    },

    findCached(spaceId, request, tasks) {
      const s = live(spaceId);
      if (!s) return null;
      const key = cacheKey(spaceId, request, tasks);
      const hit = s.cache.get(key);
      if (!hit) return null;
      if (now() - hit.at >= ttlMs) {
        s.cache.delete(key);
        return null;
      }
      return { ...structuredClone(hit.result), fromCache: true };
    },

    putAgent(spaceId, info) {
      ensure(spaceId).agents.set(info.agentId, { ...info });
    },

    putStep(spaceId, step) {
      const s = ensure(spaceId);
      const list = s.steps.get(step.agentId) ?? [];
      // 지운 사진을 가리키는 걸음이면 바로 표시한다
      const copy = { ...step };
      if (copy.shotId !== null && !s.shots.has(copy.shotId)) {
        copy.shotId = null;
        copy.label += SHOT_DROPPED;
      }
      list.push(copy);
      s.steps.set(step.agentId, list);
    },

    putShot(spaceId, agentId, jpeg) {
      if (jpeg.byteLength > maxBytes) return null;
      const s = ensure(spaceId);
      const shotId = randomUUID();
      s.shots.set(shotId, { agentId, bytes: jpeg.slice() });
      s.shotBytes += jpeg.byteLength;
      // 오래된 사진부터 지운다
      for (const oldest of s.shots.keys()) {
        if (s.shotBytes <= maxBytes) break;
        dropShot(s, oldest);
      }
      return shotId;
    },

    getSpace(spaceId) {
      const s = live(spaceId);
      if (!s) return null;
      return {
        spaceId,
        agents: [...s.agents.values()].map((a) => ({ ...a })),
        latest: Object.fromEntries([...s.latest].map(([k, v]) => [k, structuredClone(v)])),
        lastUsedAt: kstIso(new Date(s.lastUsedAt)),
      };
    },

    getTrail(spaceId, agentId) {
      const s = live(spaceId);
      if (!s) return [];
      return (s.steps.get(agentId) ?? []).map((step) => ({ ...step })).sort((a, b) => a.seq - b.seq);
    },

    getShot(spaceId, shotId) {
      const shot = live(spaceId)?.shots.get(shotId);
      return shot ? shot.bytes.slice() : null;
    },

    clearTrail(spaceId) {
      const s = live(spaceId);
      if (!s) return { ok: true };
      const busy = [...s.agents.values()].some((a) => a.state === 'queued' || a.state === 'running');
      if (busy) return { ok: false, reason: 'busy' };
      s.steps.clear();
      s.shots.clear();
      s.shotBytes = 0;
      return { ok: true };
    },

    sweep() {
      let removed = 0;
      const t = now();
      for (const [spaceId, s] of spaces) {
        if (t - s.lastUsedAt >= ttlMs) {
          spaces.delete(spaceId);
          removed += 1;
          continue;
        }
        for (const [key, hit] of s.cache) if (t - hit.at >= ttlMs) s.cache.delete(key);
      }
      return removed;
    },
  };
}
