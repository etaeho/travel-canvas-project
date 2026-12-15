// 도구 결과(ToolOutcome) → MCP 결과(CallToolResult). 04의 4-1절, 03의 3절.
// 글 하나(사진 도구는 사진 하나 더)와 구조 자료를 함께 준다. 첫 줄은 상태다.
// 마지막에 모든 글과 구조 자료를 maskSecretText로 한 번 더 거른다(05의 4-1절 7). 사진 자료는 거르지 않는다.
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { maskSecretText } from '@needed/browser-core';
import type { ReasonCode, ToolOutcome } from './types';

export interface ResultExtras {
  /** 상태 줄 뒤에 붙일 도구별 글(페이지 내용, 공간 목록) */
  body?: string;
  /** 사진. base64 */
  image?: { data: string; mimeType: string };
}

/** AI가 다음에 할 일(03의 2절). 사용자에게 전할 문장(say)과 따로 둔다 */
const NEXT_STEP: Partial<Record<ReasonCode, string>> = {
  'login-needed': 'ask_user(kind: login)로 사용자에게 로그인을 부탁하세요. 대신 로그인하지 마세요.',
  'final-step': 'ask_user(kind: final-step)로 사용자에게 이 버튼을 눌러 달라고 하세요. 대신 누르지 마세요.',
  logout: 'ask_user(kind: confirm)로 사용자에게 부탁하세요. 대신 하지 마세요.',
  'waiting-for-user': '위 문장을 사용자에게 그대로 전하고, 사용자가 마쳤다고 하면 read_page로 확인하세요.',
  'cross-site-data': '위 문장을 사용자에게 그대로 전하세요. 값을 바꿔 쓰거나 나눠 보내 피하지 마세요.',
  'secret-field': '이 칸은 사용자에게 맡기세요.',
  'card-number-text': '카드 번호는 사용자에게 맡기세요.',
  'space-limit': 'space_list로 보고 안 쓰는 공간을 space_close로 닫으세요.',
  captcha: '이 사이트를 다시 시도하지 마세요. 다른 곳을 찾으세요.',
  'site-resting': '이 사이트를 다시 시도하지 마세요. 다른 곳을 찾으세요.',
  'http-status': '이 사이트를 다시 시도하지 마세요. 다른 곳을 찾으세요.',
  'rate-limit': '이 사이트를 다시 시도하지 마세요. 다른 곳을 찾으세요.',
  'unknown-space': 'space_list로 지금 공간을 보거나 space_open으로 새로 여세요.',
  'stale-ref': 'read_page로 페이지를 다시 읽으세요.',
  'unknown-ref': 'read_page로 페이지를 읽고 그 요소 번호를 쓰세요.',
  'window-closed': 'space_open으로 새 공간을 여세요.',
};

/** 구조 자료 안의 모든 글을 거른다 */
function maskDeep(value: unknown): unknown {
  if (typeof value === 'string') return maskSecretText(value);
  if (Array.isArray(value)) return value.map(maskDeep);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value)) out[key] = maskDeep(inner);
    return out;
  }
  return value;
}

/** 상태 줄과 공통 줄 */
export function outcomeLines(outcome: ToolOutcome): string[] {
  const lines = [outcome.reason ? `상태: ${outcome.status} (${outcome.reason})` : `상태: ${outcome.status}`];
  if (outcome.space) lines.push(`공간: ${outcome.space.id} "${outcome.space.name}"`);
  if (outcome.url) lines.push(`주소: ${outcome.url}`);
  if (outcome.title !== undefined) lines.push(`제목: ${outcome.title}`);
  const button = outcome.data?.button;
  if (outcome.reason === 'final-step' && typeof button === 'string') lines.push(`사람이 누를 버튼: [${button}]`);
  if (outcome.say) lines.push(`사용자에게 전할 말: ${outcome.say}`);
  const next = outcome.reason ? NEXT_STEP[outcome.reason] : undefined;
  if (next && outcome.status !== 'ok') lines.push(`할 일: ${next}`);
  if (outcome.hint) lines.push(`안내: ${outcome.hint}`);
  return lines;
}

export function toCallToolResult(outcome: ToolOutcome, extras: ResultExtras = {}): CallToolResult {
  let text = outcomeLines(outcome).join('\n');
  if (extras.body) text += `\n\n${extras.body}`;
  const content: CallToolResult['content'] = [{ type: 'text', text: maskSecretText(text) }];
  if (extras.image) content.push({ type: 'image', data: extras.image.data, mimeType: extras.image.mimeType });
  const result: CallToolResult = {
    content,
    structuredContent: maskDeep(outcome) as Record<string, unknown>,
  };
  if (outcome.status === 'error') result.isError = true;
  return result;
}
