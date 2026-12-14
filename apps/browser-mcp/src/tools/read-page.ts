// read_page 도구(05의 4-6절). 글은 03의 3절 모양이다.
import { z } from 'zod';
import { SAY, errorOutcome, restingUntil } from '../actions/common';
import { DEFAULT_MAX_CHARS, readPage } from '../page/read';
import type { PageElement } from '../types';
import { defineTool, spaceArg, withSpace } from './common';

const KIND: Record<PageElement['kind'], string> = {
  link: '링크',
  button: '버튼',
  input: '입력칸',
  select: '고르기',
  textarea: '글칸',
  other: '요소',
};

const FIELD: Record<NonNullable<PageElement['field']>, string> = {
  text: '글',
  email: '이메일',
  tel: '전화',
  date: '날짜',
  number: '숫자',
  search: '검색',
  checkbox: '체크',
  radio: '하나 고르기',
  secret: '비밀',
  file: '파일',
  other: '기타',
};

/** 요소 한 줄. 예: e5 버튼 "예약 확정" · 마지막 단계 · 사용자가 누름 */
export function elementLine(el: PageElement): string {
  let line = `${el.ref} ${KIND[el.kind]}`;
  if (el.field) line += `(${FIELD[el.field]})`;
  if (el.text) line += ` "${el.text}"`;
  if (el.field === 'secret') line += ' 값 가림 · 사용자가 채움';
  else if (el.value !== undefined) line += ` 값 "${el.value}"`;
  if (el.href) line += ` → ${el.href}`;
  if (el.flags.includes('final-step')) line += ' · 마지막 단계 · 사용자가 누름';
  if (el.flags.includes('login-form')) line += ' · 로그인 폼';
  if (el.flags.includes('disabled')) line += ' · 누를 수 없음';
  return line;
}

export const readPageTool = defineTool({
  name: 'read_page',
  title: '페이지 읽기 / Read page',
  inputSchema: {
    space: spaceArg,
    maxChars: z
      .number()
      .int()
      .min(1000)
      .max(50000)
      .optional()
      .describe(`글을 이만큼까지 준다(기본 ${DEFAULT_MAX_CHARS}) / max characters of page text`),
  },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  async run(args, ctx) {
    return withSpace(ctx, args.space, async (space) => {
      const ref = { id: space.id, name: space.name };
      let page;
      try {
        page = await readPage(space, args.maxChars !== undefined ? { maxChars: args.maxChars } : {});
      } catch (error) {
        return { outcome: await errorOutcome(space, error) };
      }
      if (page.captcha) {
        // 보안 문자: 글을 주지 않고 사이트를 쉬게 한다(05의 4-1절 6)
        let host = '';
        try {
          host = new URL(page.url).hostname.toLowerCase();
        } catch {
          // 주소가 아니면 쉬게 할 사이트가 없다
        }
        if (host) ctx.manager.limiter.markBlocked(host, 'captcha');
        return {
          outcome: { status: 'blocked', reason: 'captcha', space: ref, url: page.url, title: page.title, say: SAY.blocked(restingUntil(ctx.manager.limiter, host)) },
        };
      }
      const body = `${page.text}\n\n[요소]\n${page.elements.length > 0 ? page.elements.map(elementLine).join('\n') : '없음'}`;
      return {
        outcome: {
          status: 'ok',
          space: ref,
          url: page.url,
          title: page.title,
          ...(page.loginForm ? { say: SAY.login(space) } : {}),
          data: { text: page.text, elements: page.elements, loginForm: page.loginForm, truncated: page.truncated },
        },
        extras: { body },
      };
    });
  },
});
