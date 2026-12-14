// ask_user 처리(05의 4-8절, 04의 8절, 02의 B-F11).
// AI 도구가 elicitation을 받으면 "창에서 마쳤나요" 하나만 묻는다. 받지 않으면 묻지 않고 "사용자 확인 대기" 결과를 준다.
// 비밀번호·카드·인증번호 같은 값은 묻지 않는다. 묻는 칸은 done 하나뿐이다.
// 사람 답을 기다리는 동안 그 공간에서 AI 동작을 하지 않는다(space.asking).
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { ErrorCode, McpError, type ClientCapabilities } from '@modelcontextprotocol/sdk/types.js';
import { classifyUrl, maskSecretText } from '@needed/browser-core';
import type { Space } from '../browser/space';
import { openPage } from '../page/read';
import { inspectList, settled } from '../page/scripts';
import type { ToolOutcome } from '../types';

export type AskKind = 'login' | 'final-step' | 'confirm';
export type AskAnswer = 'done' | 'declined' | 'cancel' | 'no-answer';

/** 묻는 칸의 제목 */
export const DONE_TITLE = '창에서 마쳤습니다';

/** elicitation으로 보내는 스키마. 칸은 done 하나뿐이다 */
export const DONE_SCHEMA = {
  type: 'object',
  properties: {
    done: { type: 'boolean', title: DONE_TITLE, description: '창에서 할 일을 마쳤으면 켜 주세요.' },
  },
  required: ['done'],
} as const;

/** 종류별 할 일. 사용자에게 전할 문장에 쓴다(03의 6절) */
const TODO: Record<AskKind, string> = {
  login: '로그인해 주세요',
  'final-step': '내용을 보시고 마지막 버튼을 직접 눌러 주세요',
  confirm: '확인해 주세요',
};

/** 답을 받은 뒤 AI가 할 일 */
const NEXT: Record<AskAnswer, string> = {
  done: '사용자가 마쳤다고 했습니다. read_page로 확인하세요.',
  declined: '사용자가 아직 마치지 않았다고 했습니다. 일을 멈추고 사용자에게 어떻게 할지 물으세요.',
  cancel: '사용자가 취소했습니다. 일을 멈추고 사용자에게 다시 물으세요.',
  'no-answer': '시간 안에 답이 없었습니다. 일을 멈추고 사용자에게 물으세요.',
};

/**
 * 클라이언트가 form elicitation을 받는가.
 * SDK 1.32.2는 초기화 때 `elicitation: {}`을 `{ form: {} }`로 바꿔 둔다. url만 알린 클라이언트는 받지 않는 것으로 본다.
 */
export function supportsElicitation(capabilities: ClientCapabilities | undefined): boolean {
  const elicitation = capabilities?.elicitation as Record<string, unknown> | undefined;
  if (!elicitation) return false;
  return elicitation.form !== undefined || Object.keys(elicitation).length === 0;
}

/** 지금 페이지가 로그인 화면인가(보이는 비밀번호 칸, 로그인 주소, 응답 코드 401) */
async function onLoginScreen(space: Space): Promise<boolean> {
  const page = openPage(space);
  const list = await settled(page, () => inspectList(page));
  return list.some((el) => el.tag === 'input' && el.type === 'password') || classifyUrl(space.currentUrl()) === 'login' || space.lastStatus === 401;
}

export interface AskResultText {
  outcome: ToolOutcome;
  /** 결과 글에 붙일 줄 */
  body?: string;
}

export async function askUser(
  server: McpServer,
  space: Space,
  request: { kind: AskKind; message: string },
  options: { timeoutMs: number },
): Promise<AskResultText> {
  const ref = { id: space.id, name: space.name };
  openPage(space);
  if (!supportsElicitation(server.server.getClientCapabilities())) {
    return {
      outcome: {
        status: 'needs_user',
        reason: 'waiting-for-user',
        space: ref,
        url: maskSecretText(space.currentUrl()),
        say: `사용자 확인 대기: '${space.name}' 창에서 ${TODO[request.kind]}. 마치면 알려 주세요.`,
        data: { answer: null, kind: request.kind },
      },
    };
  }

  let answer: AskAnswer;
  space.asking = true;
  try {
    const result = await server.server.elicitInput(
      { mode: 'form', message: `'${space.name}' 창: ${request.message}`, requestedSchema: DONE_SCHEMA as never },
      { timeout: options.timeoutMs },
    );
    if (result.action === 'accept') answer = result.content?.done === true ? 'done' : 'declined';
    else if (result.action === 'decline') answer = 'declined';
    else answer = 'cancel';
  } catch (error) {
    if (!(error instanceof McpError && error.code === ErrorCode.RequestTimeout)) throw error;
    answer = 'no-answer';
  } finally {
    space.asking = false;
  }

  // 답을 받은 뒤 그 공간 페이지를 다시 본다
  openPage(space);
  await space.settle(5_000);
  const data: Record<string, unknown> = { answer, kind: request.kind };
  if (request.kind === 'login') data.loggedIn = !(await onLoginScreen(space));
  space.touch();
  let title: string | undefined;
  try {
    title = maskSecretText(await settled(space.page, () => space.title()));
  } catch {
    // 제목을 못 읽어도 답은 준다
  }
  const outcome: ToolOutcome = { status: 'ok', space: ref, url: maskSecretText(space.currentUrl()), data };
  if (title !== undefined) outcome.title = title;
  return { outcome, body: `답: ${answer}\n할 일: ${NEXT[answer]}` };
}
