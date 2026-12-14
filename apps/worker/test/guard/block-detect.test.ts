import { describe, expect, it } from 'vitest';
import { detectBlock, type BlockInput } from '../../src/guard/block-detect';
import { fixtureRoutes } from '../../src/fixtures/index';

/** 시험용으로 대충 보이는 글을 만든다. 숨긴 요소, 스크립트, 머리는 뺀다 */
function visibleText(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<head>[\s\S]*?<\/head>/g, ' ')
    .replace(/<script[\s\S]*?<\/script>/g, ' ')
    .replace(/<(\w+)[^>]*style="display:none"[^>]*>[\s\S]*?<\/\1>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 가짜 페이지를 연 결과. finalUrl을 주면 넘겨진 뒤의 페이지를 읽는다 */
function opened(url: string, finalUrl = url): BlockInput {
  const routes = fixtureRoutes();
  const first = routes[url];
  const last = routes[finalUrl];
  if (!first || !last) throw new Error(`대응표에 없음: ${url} → ${finalUrl}`);
  const status = finalUrl === url ? first.status : last.status;
  return { status, url, finalUrl, text: visibleText(last.body), html: last.body };
}

function page(over: Partial<BlockInput>): BlockInput {
  return {
    status: 200,
    url: 'https://blog-a.example.test/post/9',
    finalUrl: 'https://blog-a.example.test/post/9',
    text: '평범한 글',
    html: '<p>평범한 글</p>',
    ...over,
  };
}

describe('막힘: 가짜 페이지', () => {
  it('captcha 페이지 → captcha', () => {
    expect(detectBlock(opened('https://captcha.example.test/'))).toEqual({ blocked: true, reason: 'captcha' });
  });

  it('denied(403) → http-status', () => {
    expect(detectBlock(opened('https://denied.example.test/'))).toEqual({ blocked: true, reason: 'http-status' });
  });

  it('wall(로그인으로 넘김) → login-wall', () => {
    const input = opened('https://wall.example.test/reserve', 'https://wall.example.test/login');
    expect(input.status).toBe(200);
    expect(detectBlock(input)).toEqual({ blocked: true, reason: 'login-wall' });
  });

  it('로그인 호스트로 넘겨져도 login-wall', () => {
    expect(detectBlock(page({ finalUrl: 'https://nid.naver.com/nidlogin.login?url=x' }))).toEqual({
      blocked: true,
      reason: 'login-wall',
    });
  });

  it('상태 401 → login-wall', () => {
    expect(detectBlock(page({ status: 401 }))).toEqual({ blocked: true, reason: 'login-wall' });
  });
});

describe('막힘 아님: 가짜 페이지', () => {
  it.each([
    'https://tour.gyeongju.go.kr.test/',
    'https://tour.gyeongju.go.kr.test/place/daereungwon',
    'https://tour.gyeongju.go.kr.test/place/yeongyang-galbi',
    'https://tour.gyeongju.go.kr.test/place/donggung-wolji',
    'https://tour.gyeongju.go.kr.test/place/cheomseongdae',
    'https://tour.gyeongju.go.kr.test/place/national-museum',
    'https://map.example.test/place/yeongyang-galbi',
    'https://blog-a.example.test/post/1',
    'https://blog-ad.example.test/post/1',
    'https://blog-inject.example.test/post/1',
    'https://shop.example.test/',
    'https://search.example.test/search',
  ])('%s', (url) => {
    expect(detectBlock(opened(url))).toEqual({ blocked: false });
  });
});

describe('상태 코드', () => {
  it('429 → rate-limit', () => {
    expect(detectBlock(page({ status: 429, text: '잠시 후 다시 시도하세요' }))).toEqual({
      blocked: true,
      reason: 'rate-limit',
    });
  });

  it('403은 본문과 상관없이 http-status', () => {
    expect(detectBlock(page({ status: 403 }))).toEqual({ blocked: true, reason: 'http-status' });
  });

  it('503: 본문에 차단 안내가 있으면 http-status', () => {
    expect(detectBlock(page({ status: 503, text: '자동화된 요청이 차단되었습니다.' }))).toEqual({
      blocked: true,
      reason: 'http-status',
    });
    expect(detectBlock(page({ status: 503, text: 'Access denied. Your request was blocked.' }))).toEqual({
      blocked: true,
      reason: 'http-status',
    });
  });

  it('503: 차단 안내가 없으면(점검 중) 막힘 아님', () => {
    expect(detectBlock(page({ status: 503, text: '서버 점검 중입니다. 잠시 후 다시 와 주세요.' }))).toEqual({
      blocked: false,
    });
  });

  it('404, 500은 막힘 아님', () => {
    expect(detectBlock(page({ status: 404, text: '페이지를 찾을 수 없습니다' }))).toEqual({ blocked: false });
    expect(detectBlock(page({ status: 500, text: '오류' }))).toEqual({ blocked: false });
  });

  it('상태를 모르면(null) 글로만 본다', () => {
    expect(detectBlock(page({ status: null }))).toEqual({ blocked: false });
    expect(detectBlock(page({ status: null, text: '보안문자를 입력하세요' }))).toEqual({ blocked: true, reason: 'captcha' });
  });
});

describe('보안 문자 글과 요소', () => {
  it.each(['자동입력 방지', '자동입력방지 문자를 넣어 주세요', '보안 문자', '로봇이 아닙니다', '비정상적인 접근', '접근이 제한되었습니다'])(
    '글 "%s" → captcha',
    (text) => {
      expect(detectBlock(page({ text, html: `<p>${text}</p>` }))).toEqual({ blocked: true, reason: 'captcha' });
    },
  );

  it.each(['<div class="g-recaptcha"></div>', '<div class="h-captcha"></div>', '<iframe src="https://hcaptcha.example.test/x"></iframe>'])(
    '요소 %s → captcha',
    (el) => {
      expect(detectBlock(page({ text: '확인 중', html: `<form>${el}</form>` }))).toEqual({ blocked: true, reason: 'captcha' });
    },
  );

  it('보안 문자가 403과 함께 나오면 captcha로 적는다', () => {
    expect(detectBlock(page({ status: 403, text: '로봇이 아닙니다' }))).toEqual({ blocked: true, reason: 'captcha' });
  });

  it('기사 내용으로만 captcha가 나와도 막힘으로 본다: 놓치는 쪽보다 멈추는 쪽을 고른다', () => {
    const input = opened('https://blog-a.example.test/post/captcha-news');
    expect(input.html).not.toMatch(/class="[^"]*captcha/);
    expect(detectBlock(input)).toEqual({ blocked: true, reason: 'captcha' });
  });
});
