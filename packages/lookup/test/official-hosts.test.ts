import { describe, expect, it } from 'vitest';
import { ALWAYS_OFFICIAL_SUFFIXES, PLACE_OFFICIAL_HOSTS, isOfficialHost } from '../src/index';

describe('isOfficialHost', () => {
  it('지자체 누리집(.go.kr)은 늘 공식이다', () => {
    expect(isOfficialHost('https://www.gyeongju.go.kr/tour/page.do?mnu_uid=2292', null)).toBe(true);
  });

  it('한국관광공사(visitkorea.or.kr)와 그 하위는 늘 공식이다', () => {
    expect(isOfficialHost('https://korean.visitkorea.or.kr/detail/rem_detail.do', null)).toBe(true);
    expect(isOfficialHost('https://visitkorea.or.kr/', null)).toBe(true);
  });

  it('블로그는 공식이 아니다', () => {
    expect(isOfficialHost('https://blog.naver.com/someone/123', 'gj-bulguksa')).toBe(false);
  });

  it('끝이 맞아야 한다. 가운데에 .go.kr이 있어도 공식이 아니다', () => {
    expect(isOfficialHost('https://gyeongju.go.kr.evil.test/', null)).toBe(false);
    expect(isOfficialHost('https://notgo.kr/', null)).toBe(false);
    expect(isOfficialHost('https://fakevisitkorea.or.kr/', null)).toBe(false);
  });

  it('주소의 사용자 칸으로 속여도 실제 호스트로 판단한다', () => {
    expect(isOfficialHost('https://www.gyeongju.go.kr@evil.test/', null)).toBe(false);
  });

  it('http, https가 아니거나 주소가 아니면 공식이 아니다', () => {
    expect(isOfficialHost('ftp://www.gyeongju.go.kr/', null)).toBe(false);
    expect(isOfficialHost('공식 누리집', null)).toBe(false);
    expect(isOfficialHost('', null)).toBe(false);
  });

  it('장소 자체 누리집은 그 장소에서만 공식이다', () => {
    expect(isOfficialHost('http://www.bulguksa.or.kr/bbs/content.php', 'gj-bulguksa')).toBe(true);
    expect(isOfficialHost('http://www.bulguksa.or.kr/bbs/content.php', 'gj-seokguram')).toBe(false);
    expect(isOfficialHost('http://www.bulguksa.or.kr/bbs/content.php', null)).toBe(false);
  });

  it('시험용 가짜 호스트는 extraHosts로만 공식이 된다', () => {
    const url = 'https://tour.gyeongju.go.kr.test/daereungwon';
    expect(isOfficialHost(url, null)).toBe(false);
    expect(isOfficialHost(url, null, ['tour.gyeongju.go.kr.test'])).toBe(true);
    expect(isOfficialHost('https://evil-tour.gyeongju.go.kr.test/', null, ['tour.gyeongju.go.kr.test'])).toBe(false);
  });

  it('목록은 정해진 모양이다', () => {
    expect(ALWAYS_OFFICIAL_SUFFIXES).toEqual(['.go.kr', 'visitkorea.or.kr']);
    for (const hosts of Object.values(PLACE_OFFICIAL_HOSTS)) {
      for (const h of hosts) expect(h).toMatch(/^[a-z0-9.-]+$/);
    }
  });
});
