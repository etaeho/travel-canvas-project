// 작업 기록(05의 2-4절, 04의 9절). 도구 호출마다 한 줄을 로컬 파일에만 남긴다.
// 정한 칸만 남긴다. 쓴 글, 페이지 글, 칸 값, 요소 글자, 질의 문자열, ask_user 메시지, 사진은 남기지 않는다.
// 이 파일에는 네트워크 코드를 두지 않는다. 기록을 밖으로 보내지 않는다.
import { appendFileSync, chmodSync, mkdirSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { maskSecretText, siteOf } from '@needed/browser-core';
import type { ReasonCode, ToolStatus } from '../types';

export interface WorkLogLine {
  /** ISO 시각 */
  at: string;
  space: string | null;
  tool: string;
  /** 등록 도메인 */
  site: string | null;
  /** 질의·# 뒤를 뺀 경로, 200자까지 */
  path: string | null;
  status: ToolStatus;
  reason: ReasonCode | null;
  ms: number;
}

/** 칸 순서. 이 밖의 칸은 남기지 않는다 */
const KEYS = ['at', 'space', 'tool', 'site', 'path', 'status', 'reason', 'ms'] as const satisfies readonly (keyof WorkLogLine)[];

const PATH_MAX = 200;
const DAY_MS = 86_400_000;
const FILE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})\.jsonl$/;

export interface WorkLog {
  write(line: WorkLogLine): void;
  /** 보관 기간보다 오래된 파일을 지운다. 지운 파일 이름 */
  prune(): string[];
}

export interface WorkLogOptions {
  dir: string;
  /** 보관 일수 */
  days: number;
  now?: () => number;
}

/** 주소 → 기록에 남길 사이트와 경로. 질의와 # 뒤는 뗀다 */
export function toLogPath(url: string | null | undefined): { site: string | null; path: string | null } {
  if (!url) return { site: null, path: null };
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { site: null, path: null };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return { site: null, path: null };
  return { site: siteOf(parsed.hostname), path: maskSecretText(parsed.pathname).slice(0, PATH_MAX) };
}

/** 사용자 컴퓨터 시간대의 날짜 */
function localDay(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** 사용자 컴퓨터 시간대의 그날 0시 */
function localMidnight(year: number, month: number, day: number): number {
  return new Date(year, month - 1, day).getTime();
}

function warn(message: string): void {
  // 진단은 표준 오류로만. 한 줄
  process.stderr.write(`needed-browser: ${message.replace(/\s+/g, ' ')}\n`);
}

/** 정한 칸만 뽑는다. 타입을 우회해 들어온 칸도 남기지 않는다 */
function pick(line: WorkLogLine): WorkLogLine {
  const out = {} as Record<(typeof KEYS)[number], unknown>;
  for (const key of KEYS) out[key] = line[key] ?? null;
  const picked = out as unknown as WorkLogLine;
  if (typeof picked.path === 'string') picked.path = picked.path.slice(0, PATH_MAX);
  return picked;
}

export function createWorkLog(options: WorkLogOptions): WorkLog {
  const now = options.now ?? Date.now;
  let ready = false;

  function ensureDir(): void {
    if (ready) return;
    mkdirSync(options.dir, { recursive: true, mode: 0o700 });
    if (process.platform !== 'win32') chmodSync(options.dir, 0o700);
    ready = true;
  }

  return {
    write(line) {
      try {
        ensureDir();
        const file = join(options.dir, `${localDay(now())}.jsonl`);
        appendFileSync(file, `${JSON.stringify(pick(line))}\n`, { mode: 0o600 });
      } catch (error) {
        warn(`작업 기록을 쓰지 못했습니다(${(error as NodeJS.ErrnoException).code ?? 'error'}).`);
      }
    },

    prune() {
      const removed: string[] = [];
      let names: string[];
      try {
        names = readdirSync(options.dir);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          warn(`작업 기록 폴더를 읽지 못했습니다(${(error as NodeJS.ErrnoException).code ?? 'error'}).`);
        }
        return removed;
      }
      const t = new Date(now());
      const today = localMidnight(t.getFullYear(), t.getMonth() + 1, t.getDate());
      for (const name of names) {
        const m = FILE_PATTERN.exec(name);
        if (!m) continue;
        const day = localMidnight(Number(m[1]), Number(m[2]), Number(m[3]));
        // 오늘을 0일로 세어 보관 일수 이상 지난 파일
        if (Math.round((today - day) / DAY_MS) < options.days) continue;
        try {
          unlinkSync(join(options.dir, name));
          removed.push(name);
        } catch (error) {
          warn(`오래된 작업 기록을 지우지 못했습니다(${(error as NodeJS.ErrnoException).code ?? 'error'}).`);
        }
      }
      return removed;
    },
  };
}
