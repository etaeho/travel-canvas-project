import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { INSPECT_JS, VISIBLE_TEXT_JS } from '../src/page-scripts';

// 바깥 접속은 없다. page.setContent로 HTML 글을 바로 연다.
let browser: Browser;

beforeAll(async () => {
  browser = await chromium.launch({ headless: true });
});

afterAll(async () => {
  await browser?.close();
});

const HTML = `<!doctype html><html lang="ko"><head><meta charset="utf-8"></head>
<body style="background:#fff">
  <p>보이는 안내 글</p>
  <p style="color:#fff">흰글씨지시</p>
  <p style="position:absolute;left:-9999px">화면밖지시</p>
  <p aria-hidden="true">숨긴지시</p>
  <form action="/search" role="search">
    <input name="q" placeholder="검색">
    <button type="submit">찾기</button>
  </form>
  <a href="/guide">예약 안내</a>
</body></html>`;

describe('VISIBLE_TEXT_JS', () => {
  it('흰 글씨·화면 밖·aria-hidden 글이 빠진다', async () => {
    const page = await browser.newPage();
    try {
      await page.setContent(HTML);
      const text = await page.evaluate<string>(VISIBLE_TEXT_JS);
      expect(text).toContain('보이는 안내 글');
      expect(text).not.toContain('흰글씨지시');
      expect(text).not.toContain('화면밖지시');
      expect(text).not.toContain('숨긴지시');
    } finally {
      await page.close();
    }
  });
});

describe('INSPECT_JS', () => {
  it('보이는 요소 목록과 폼을 준다', async () => {
    const page = await browser.newPage();
    try {
      await page.setContent(HTML);
      const list = await page.evaluate<{ tag: string; ref: string; text: string; form: { role: string | null } | null }[]>(
        `(${INSPECT_JS})(${JSON.stringify({ mode: 'list' })})`,
      );
      expect(list.map((e) => e.tag)).toEqual(['input', 'button', 'a']);
      expect(list.map((e) => e.ref)).toEqual(['ref_1', 'ref_2', 'ref_3']);
      expect(list[1]?.text).toBe('찾기');
      expect(list[0]?.form?.role).toBe('search');
      expect(list[2]?.form).toBeNull();
    } finally {
      await page.close();
    }
  });
});

describe('INSPECT_JS가 칸 값을 가져오지 않는다(05의 4-6절)', () => {
  const FORM = `<!doctype html><html><body>
    <form action="/login" method="post">
      <label for="pw">비밀번호</label>
      <input id="pw" type="password" name="p" value="PW-attr-1">
      <label>이름 <input name="n" value="ATTR-NAME-1"></label>
      <input type="hidden" name="h" value="HIDDEN-VAL-1">
      <input type="submit" value="로그인">
      <button type="button" value="BTN-VAL" disabled>버튼</button>
    </form></body></html>`;

  it('입력 칸의 value 속성은 null, 버튼 모양만 value를 준다. 라벨과 꺼짐을 준다', async () => {
    const page = await browser.newPage();
    try {
      await page.setContent(FORM);
      await page.fill('#pw', 'PW-typed-1');
      const list = await page.evaluate<
        { tag: string; type: string | null; value: string | null; label?: string | null; disabled?: boolean }[]
      >(`(${INSPECT_JS})(${JSON.stringify({ mode: 'list' })})`);
      const json = JSON.stringify(list);
      expect(json).not.toContain('PW-attr-1');
      expect(json).not.toContain('PW-typed-1');
      expect(json).not.toContain('ATTR-NAME-1');
      expect(json).not.toContain('HIDDEN-VAL-1');
      const pw = list.find((e) => e.type === 'password');
      expect(pw?.value).toBeNull();
      expect(pw?.label).toBe('비밀번호');
      expect(list.find((e) => e.tag === 'input' && e.type === null)?.label).toBe('이름');
      expect(list.find((e) => e.type === 'submit')?.value).toBe('로그인');
      const button = list.find((e) => e.tag === 'button');
      expect(button?.value).toBe('BTN-VAL');
      expect(button?.disabled).toBe(true);
      expect(pw?.disabled).toBe(false);
    } finally {
      await page.close();
    }
  });
});
