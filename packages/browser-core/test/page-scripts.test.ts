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
