// 사이트 이름표 시험(05의 8절 X10).
import { describe, expect, it } from 'vitest';
import { isBlogHost, siteLabel } from '../../src/agent/site-labels';

describe('사이트 이름표', () => {
  it('아는 호스트는 이름표를 준다', () => {
    expect(siteLabel('gyeongju.go.kr')).toBe('경주시 관광 안내');
    expect(siteLabel('www.gyeongju.go.kr')).toBe('경주시 관광 안내');
    expect(siteLabel('korean.visitkorea.or.kr')).toBe('대한민국 구석구석');
    expect(siteLabel('map.naver.com')).toBe('네이버 지도');
    expect(siteLabel('place.map.kakao.com')).toBe('카카오맵');
  });

  it('블로그 호스트는 "블로그"로 묶는다', () => {
    for (const host of ['blog.naver.com', 'm.blog.naver.com', 'someone.tistory.com', 'brunch.co.kr']) {
      expect(siteLabel(host), host).toBe('블로그');
      expect(isBlogHost(host)).toBe(true);
    }
    expect(isBlogHost('map.naver.com')).toBe(false);
  });

  it('모르는 호스트는 호스트 그대로', () => {
    expect(siteLabel('shop.example.test')).toBe('shop.example.test');
    expect(siteLabel('Shop.Example.Test.')).toBe('shop.example.test');
    // 이름이 비슷하기만 한 호스트는 이름표를 주지 않는다
    expect(siteLabel('gyeongju.go.kr.evil.example')).toBe('gyeongju.go.kr.evil.example');
    expect(siteLabel('notblog.naver.com')).toBe('notblog.naver.com');
  });
});
