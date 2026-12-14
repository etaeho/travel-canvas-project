// 가짜 Claude 대본을 짓는 도우미. 대본은 차례마다 내용 블록, stop_reason, usage를 적는다.
import type { ContentBlock } from '../../../src/claude/client';
import type { FakeTurn } from '../../../src/claude/fake';

let n = 0;
const id = () => `toolu_s${++n}`;

export const USAGE = { input_tokens: 1000, output_tokens: 100 };

/** 브라우저 도구 호출 */
export function browser(name: string, input: Record<string, unknown> = {}): ContentBlock {
  return { type: 'tool_use', id: id(), name, input, toolset_name: 'browser' };
}

export const navigate = (url: string) => browser('navigate', { url });
export const readText = () => browser('get_page_text');

/** report_findings 호출 */
export function report(findings: Record<string, unknown>[], notFound: string[] = []): ContentBlock {
  return { type: 'tool_use', id: id(), name: 'report_findings', input: { findings, notFound } };
}

export function turn(content: ContentBlock[], stop_reason: string | null = 'tool_use'): FakeTurn {
  return { content, stop_reason, usage: { ...USAGE } };
}

export const TOUR = 'https://tour.gyeongju.go.kr.test';
