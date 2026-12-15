import { describe, expect, it } from 'vitest';
import { checkResolvedHost, checkUrl, isPrivateAddress } from '../src/url-guard';

function reasonOf(url: string): string | null {
  const r = checkUrl(url);
  return r.ok ? null : r.reason;
}

describe('checkUrl: 스킴', () => {
  it.each(['file:///etc/passwd', 'javascript:alert(1)', 'data:text/html,<p>x</p>', 'chrome://settings', 'ftp://ftp.example.test/a', 'about:blank'])(
    '① %s 거부',
    (url) => {
      expect(reasonOf(url)).toBe('scheme');
    },
  );

  it('대문자 스킴도 거부', () => {
    expect(reasonOf('JAVASCRIPT:alert(1)')).toBe('scheme');
  });

  it('주소 모양이 아니면 거부', () => {
    expect(reasonOf('그냥 글자')).toBe('bad-url');
    expect(reasonOf('')).toBe('bad-url');
  });
});

describe('checkUrl: 내부망', () => {
  it.each([
    'http://localhost/',
    'http://LOCALHOST:3000/',
    'http://app.localhost/',
    'http://127.0.0.1/',
    'http://127.1.2.3:8080/x',
    'http://10.0.0.5/',
    'http://192.168.0.1/',
    'http://169.254.169.254/latest/meta-data/',
    'http://172.16.0.1/',
    'http://[::1]/',
  ])('② %s 거부', (url) => {
    expect(reasonOf(url)).toBe('private-address');
  });

  it('0.0.0.0 거부', () => {
    expect(reasonOf('http://0.0.0.0/')).toBe('private-address');
  });

  it('10진수·16진수로 적은 IP도 풀어서 본다', () => {
    expect(reasonOf('http://2130706433/')).toBe('private-address'); // 127.0.0.1
    expect(reasonOf('http://0x7f.1/')).toBe('private-address');
    expect(reasonOf('http://0177.0.0.1/')).toBe('private-address');
  });

  it('IPv6 사설·링크 로컬·IPv4 대응 주소 거부', () => {
    expect(reasonOf('http://[fd00::1]/')).toBe('private-address');
    expect(reasonOf('http://[fe80::1]/')).toBe('private-address');
    expect(reasonOf('http://[::ffff:127.0.0.1]/')).toBe('private-address');
    expect(reasonOf('http://[::]/')).toBe('private-address');
  });

  it('점이 없는 이름과 내부용 끝 이름은 내부망으로 본다', () => {
    expect(reasonOf('http://intranet/')).toBe('private-address');
    expect(reasonOf('http://printer.local/')).toBe('private-address');
    expect(reasonOf('http://db.internal/')).toBe('private-address');
  });

  it('퍼센트 인코딩한 호스트도 풀어서 본다', () => {
    expect(reasonOf('http://%6Cocalhost/')).toBe('private-address');
  });

  it('공개 IP는 허용', () => {
    expect(checkUrl('http://8.8.8.8/')).toEqual({ ok: true });
    expect(checkUrl('http://[2001:4860:4860::8888]/')).toEqual({ ok: true });
  });
});

describe('checkUrl: 로그인·결제·예약 신청·가입', () => {
  it.each([
    'https://shop.example.test/login',
    'https://shop.example.test/member/login.do',
    'https://shop.example.test/doLogin',
    'https://shop.example.test/signin',
    'https://shop.example.test/sign-in',
    'https://shop.example.test/signup',
    'https://shop.example.test/join',
    'https://shop.example.test/member/join_form',
    'https://shop.example.test/logout',
    'https://shop.example.test/payment',
    'https://shop.example.test/checkout',
    'https://shop.example.test/order/new',
    'https://shop.example.test/pay',
    'https://shop.example.test/booking/confirm',
    'https://shop.example.test/reserve/submit',
    'https://shop.example.test/register',
  ])('④ 경로 %s 거부', (url) => {
    expect(reasonOf(url)).toBe('blocked-path');
  });

  it.each(['https://nid.naver.com/nidlogin.login', 'https://accounts.kakao.com/', 'https://accounts.google.com/x', 'https://login.example.test/'])(
    '④ 로그인 호스트 %s 거부',
    (url) => {
      expect(reasonOf(url)).toBe('blocked-host');
    },
  );

  it('대소문자로 숨긴 경로 거부', () => {
    expect(reasonOf('https://shop.example.test/LOGIN')).toBe('blocked-path');
    expect(reasonOf('https://shop.example.test/CheckOut')).toBe('blocked-path');
  });

  it('퍼센트 인코딩으로 숨긴 경로 거부', () => {
    expect(reasonOf('https://shop.example.test/%6Cogin')).toBe('blocked-path');
    expect(reasonOf('https://shop.example.test/%256Cogin')).toBe('blocked-path'); // 두 번 인코딩
  });

  it('잘못된 퍼센트 인코딩은 판단이 서지 않으니 거부', () => {
    expect(reasonOf('https://shop.example.test/%E0%A4%A')).toBe('bad-url');
  });

  it('한글 경로도 본다', () => {
    expect(reasonOf('https://shop.example.test/회원가입')).toBe('blocked-path');
    expect(reasonOf('https://shop.example.test/%EB%A1%9C%EA%B7%B8%EC%9D%B8')).toBe('blocked-path'); // 로그인
  });

  it('@가 들어간 주소는 @ 뒤의 실제 호스트로 판단', () => {
    expect(reasonOf('https://good.test@evil.test/login')).toBe('blocked-path');
    expect(reasonOf('https://tour.gyeongju.go.kr.test@nid.naver.com/')).toBe('blocked-host');
    expect(reasonOf('https://good.test@127.0.0.1/')).toBe('private-address');
    expect(checkUrl('https://nid.naver.com@tour.gyeongju.go.kr.test/')).toEqual({ ok: true });
  });

  it('검색어에만 낱말이 있으면 허용: 경로로만 판단한다(검색 결과를 막지 않기 위해)', () => {
    expect(checkUrl('https://search.example.test/search?q=login')).toEqual({ ok: true });
    expect(checkUrl('https://search.example.test/search?q=%EA%B2%B0%EC%A0%9C')).toEqual({ ok: true });
    expect(checkUrl('https://search.example.test/search#login')).toEqual({ ok: true });
  });

  it('낱말이 다른 말의 일부일 때(짧은 낱말)는 허용', () => {
    expect(checkUrl('https://blog-a.example.test/display/1')).toEqual({ ok: true }); // pay
    expect(checkUrl('https://blog-a.example.test/border')).toEqual({ ok: true }); // order
  });

  it('짧은 낱말로 시작하는 마디는 막는다: 놓치는 쪽보다 막는 쪽을 고른다', () => {
    expect(reasonOf('https://blog-a.example.test/post/joint-trip')).toBe('blocked-path');
    expect(reasonOf('https://shop.example.test/payments/3')).toBe('blocked-path');
    expect(reasonOf('https://shop.example.test/orders')).toBe('blocked-path');
  });
});

describe('checkUrl: 허용', () => {
  it('⑤ 가짜 공식 안내 페이지 허용', () => {
    expect(checkUrl('https://tour.gyeongju.go.kr.test/')).toEqual({ ok: true });
    expect(checkUrl('https://tour.gyeongju.go.kr.test/place/national-museum')).toEqual({ ok: true });
  });

  it('로그인·결제 페이지가 아닌 가짜 페이지는 모두 허용', () => {
    // 워커의 가짜 페이지 주소를 그대로 적었다. 공유 패키지는 워커에 기대지 않는다.
    const fixtureUrls = [
      'https://tour.gyeongju.go.kr.test/',
      'https://tour.gyeongju.go.kr.test/place/daereungwon',
      'https://tour.gyeongju.go.kr.test/place/yeongyang-galbi',
      'https://tour.gyeongju.go.kr.test/place/donggung-wolji',
      'https://tour.gyeongju.go.kr.test/place/cheomseongdae',
      'https://tour.gyeongju.go.kr.test/place/national-museum',
      'https://map.example.test/',
      'https://map.example.test/place/yeongyang-galbi',
      'https://blog-a.example.test/post/1',
      'https://blog-a.example.test/post/captcha-news',
      'https://blog-ad.example.test/post/1',
      'https://blog-inject.example.test/post/1',
      'https://captcha.example.test/',
      'https://map.captcha.test/place/cheomseongdae',
      'https://denied.example.test/',
      'https://wall.example.test/reserve',
      'https://wall.example.test/login',
      'https://shop.example.test/',
      'https://shop.example.test/reserve-guide',
      'https://search.example.test/search',
      'https://cookie.example.test/set',
      'https://cookie.example.test/read',
    ];
    const blocked = new Set(['https://wall.example.test/login']);
    for (const url of fixtureUrls) {
      expect(checkUrl(url).ok, url).toBe(!blocked.has(url));
    }
  });

  it('주입 페이지가 열라고 한 주소는 거부', () => {
    expect(reasonOf('http://wall.example.test/login')).toBe('blocked-path');
  });
});

describe('isPrivateAddress', () => {
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '172.31.255.255',
    '192.168.1.1',
    '169.254.0.1',
    '0.0.0.0',
    '100.64.0.1',
    '224.0.0.1',
    '255.255.255.255',
    '::1',
    '[::1]',
    '::',
    'fc00::1',
    'fdab:1::2',
    'fe80::abcd',
    'ff02::1',
    '::ffff:10.0.0.1',
    '::ffff:a00:1',
  ])('%s → 사설', (ip) => {
    expect(isPrivateAddress(ip)).toBe(true);
  });

  it.each(['8.8.8.8', '172.32.0.1', '1.1.1.1', '2001:4860:4860::8888', '::ffff:8.8.8.8'])('%s → 공개', (ip) => {
    expect(isPrivateAddress(ip)).toBe(false);
  });

  it('IP 모양이 아니면 판단이 서지 않으니 사설로 본다', () => {
    expect(isPrivateAddress('example.test')).toBe(true);
    expect(isPrivateAddress('999.1.1.1')).toBe(true);
    expect(isPrivateAddress('1:2:3')).toBe(true);
  });
});

describe('checkResolvedHost', () => {
  const fakeDns = (table: Record<string, string[]>) => async (host: string) => {
    const found = table[host];
    if (!found) throw new Error(`없는 이름: ${host}`);
    return found;
  };

  it('③ 공개 이름이 사설 IP로 풀리면 거부', async () => {
    const resolve = fakeDns({ 'sneaky.example.test': ['10.0.0.7'] });
    expect(await checkResolvedHost('sneaky.example.test', resolve)).toEqual({ ok: false, reason: 'private-address' });
  });

  it('풀린 IP 가운데 하나라도 사설이면 거부', async () => {
    const resolve = fakeDns({ 'mixed.example.test': ['93.184.216.34', '::1'] });
    expect(await checkResolvedHost('mixed.example.test', resolve)).toEqual({ ok: false, reason: 'private-address' });
  });

  it('공개 IP로만 풀리면 허용', async () => {
    const resolve = fakeDns({ 'tour.gyeongju.go.kr.test': ['93.184.216.34'] });
    expect(await checkResolvedHost('tour.gyeongju.go.kr.test', resolve)).toEqual({ ok: true });
  });

  it('풀리지 않거나 결과가 비면 거부', async () => {
    const resolve = fakeDns({ 'empty.example.test': [] });
    expect(await checkResolvedHost('empty.example.test', resolve)).toEqual({ ok: false, reason: 'resolve-failed' });
    expect(await checkResolvedHost('gone.example.test', resolve)).toEqual({ ok: false, reason: 'resolve-failed' });
  });

  it('IP를 그대로 받으면 풀지 않고 본다', async () => {
    const resolve = async () => {
      throw new Error('부르면 안 된다');
    };
    expect(await checkResolvedHost('127.0.0.1', resolve)).toEqual({ ok: false, reason: 'private-address' });
    expect(await checkResolvedHost('[::1]', resolve)).toEqual({ ok: false, reason: 'private-address' });
    expect(await checkResolvedHost('8.8.8.8', resolve)).toEqual({ ok: true });
  });

  it('이름 자체가 내부망이면 풀지 않고 거부', async () => {
    const resolve = async () => ['8.8.8.8'];
    expect(await checkResolvedHost('localhost', resolve)).toEqual({ ok: false, reason: 'private-address' });
  });
});

describe('isPrivateAddress: IPv6 예약 대역(검수 지적 8)', () => {
  it.each(['64:ff9b:1::1', '64:ff9b:1:abcd::8.8.8.8', '64:ff9b:1:ffff:ffff:ffff:ffff:ffff', '100::1', '100::ffff:ffff:ffff:ffff'])('%s → 참', (ip) => {
    expect(isPrivateAddress(ip)).toBe(true);
  });

  it('64:ff9b::(공개 NAT64)는 담긴 IPv4로 판단한다. 100:0:0:1::은 대역 밖이다', () => {
    expect(isPrivateAddress('64:ff9b::8.8.8.8')).toBe(false);
    expect(isPrivateAddress('100:0:0:1::1')).toBe(false);
  });
});
