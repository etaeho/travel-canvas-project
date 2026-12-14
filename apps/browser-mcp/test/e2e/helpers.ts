// 끝까지 시험 도우미(BT13). 메모리 클라이언트로 서버를 띄우고, 모든 도구 결과를 모아 둔다.
// "사람" 도우미만 시험 코드에서 공간의 페이지를 직접 다룬다(사람이 창에서 하는 일).
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { Page } from 'playwright';
import { startMcp, type McpHarness, type McpHarnessOptions } from '../server/helpers';

export interface Recorded {
  tool: string;
  result: CallToolResult;
}

export interface E2eHarness extends McpHarness {
  /** 지금까지 부른 모든 도구 결과 */
  recorded: Recorded[];
  /** 표준 오류에 쓴 모든 줄 */
  stderr: string[];
  /** 사람: 공간의 지금 페이지 */
  human(spaceId: string): Page;
}

/** 표준 오류를 엿듣는다(쓰기는 그대로 한다) */
function tapStderr(into: string[]): () => void {
  const original = process.stderr.write.bind(process.stderr);
  process.stderr.write = ((chunk: string | Uint8Array, ...rest: unknown[]) => {
    into.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
    return (original as (...args: unknown[]) => boolean)(chunk, ...rest);
  }) as typeof process.stderr.write;
  return () => {
    process.stderr.write = original;
  };
}

export async function startE2e(options: McpHarnessOptions = {}): Promise<E2eHarness> {
  const stderr: string[] = [];
  const untap = tapStderr(stderr);
  const h = await startMcp(options);
  const recorded: Recorded[] = [];
  const call = h.call;
  const dispose = h.dispose;
  return Object.assign(h, {
    recorded,
    stderr,
    async call(name: string, args: Record<string, unknown> = {}) {
      const result = await call(name, args);
      recorded.push({ tool: name, result });
      return result;
    },
    human(spaceId: string) {
      const space = h.needed.manager.getSpace(spaceId);
      if (!space) throw new Error(`공간 없음: ${spaceId}`);
      return space.page;
    },
    async dispose() {
      untap();
      await dispose();
    },
  });
}

/** 결과 하나에서 찾을 글: content의 글(사진 자료는 빼고)과 structuredContent JSON */
export function searchableText(result: CallToolResult): string {
  const texts = result.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text);
  return [...texts, JSON.stringify(result.structuredContent ?? null)].join('\n');
}

/** 폴더 안 모든 파일의 내용(하위 폴더 포함) */
export function readAllFiles(dir: string): { file: string; text: string }[] {
  const out: { file: string; text: string }[] = [];
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of names) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...readAllFiles(path));
    else out.push({ file: path, text: readFileSync(path, 'utf8') });
  }
  return out;
}

/** 사진의 몇 점 색. 다른 페이지의 캔버스로 JPEG를 푼다(바깥 접속 없음) */
export async function pixels(decoder: Page, base64: string, points: { x: number; y: number }[]): Promise<[number, number, number][]> {
  const arg = JSON.stringify({ src: `data:image/jpeg;base64,${base64}`, points });
  return decoder.evaluate<[number, number, number][]>(`(async ({ src, points }) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    return points.map(({ x, y }) => {
      const d = ctx.getImageData(x, y, 1, 1).data;
      return [d[0], d[1], d[2]];
    });
  })(${arg})`);
}

/** 상자 안쪽 다섯 점 */
export function insidePoints(box: { x: number; y: number; width: number; height: number }) {
  const cx = Math.round(box.x + box.width / 2);
  const cy = Math.round(box.y + box.height / 2);
  const dx = Math.max(1, Math.floor(box.width / 4));
  const dy = Math.max(1, Math.floor(box.height / 4));
  return [
    { x: cx, y: cy },
    { x: cx - dx, y: cy },
    { x: cx + dx, y: cy },
    { x: cx, y: cy - dy },
    { x: cx, y: cy + dy },
  ];
}

export const nearBlack = ([r, g, b]: [number, number, number]) => r < 40 && g < 40 && b < 40;
