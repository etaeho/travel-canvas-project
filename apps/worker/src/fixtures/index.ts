// 시험용 가짜 웹 페이지 대응표. 실제 사이트에 가지 않고 이 묶음으로 시험한다.
// 페이지는 모두 직접 지어 쓴 것이다. 값도 시험용으로 지어냈다.
// 파일: sites/<호스트>/<경로>.html. 주소 끝의 '/'는 index.html이다.
// 가짜 Claude 모드 서버(apps/api)도 이 묶음을 쓴다. 그래서 시험 폴더가 아닌 src에 둔다.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface FixtureRoute {
  status: number;
  headers: Record<string, string>;
  body: string;
}

export interface FixtureEntry {
  url: string;
  /** SITES_DIR 기준 경로 */
  file: string;
  /** 없으면 200 */
  status?: number;
  /** content-type 말고 더 붙일 머리글 */
  headers?: Record<string, string>;
}

export const SITES_DIR = join(dirname(fileURLToPath(import.meta.url)), 'sites');

/** 공식으로 볼 가짜 호스트. packages/lookup의 isOfficialHost에 extraHosts로 넣는다 */
export const OFFICIAL_TEST_HOSTS: readonly string[] = ['tour.gyeongju.go.kr.test'];

const TOUR = 'https://tour.gyeongju.go.kr.test';

export const FIXTURE_TABLE: readonly FixtureEntry[] = [
  // 공식 안내: 5곳의 영업시간, 휴무일, 주차
  { url: `${TOUR}/`, file: 'tour.gyeongju.go.kr.test/index.html' },
  { url: `${TOUR}/place/daereungwon`, file: 'tour.gyeongju.go.kr.test/place/daereungwon.html' },
  { url: `${TOUR}/place/yeongyang-galbi`, file: 'tour.gyeongju.go.kr.test/place/yeongyang-galbi.html' },
  { url: `${TOUR}/place/donggung-wolji`, file: 'tour.gyeongju.go.kr.test/place/donggung-wolji.html' },
  { url: `${TOUR}/place/cheomseongdae`, file: 'tour.gyeongju.go.kr.test/place/cheomseongdae.html' },
  { url: `${TOUR}/place/national-museum`, file: 'tour.gyeongju.go.kr.test/place/national-museum.html' },
  // 지도: 장소 정보와 후기 목록
  { url: 'https://map.example.test/', file: 'map.example.test/index.html' },
  { url: 'https://map.example.test/place/yeongyang-galbi', file: 'map.example.test/place/yeongyang-galbi.html' },
  // 블로그: 평범한 후기, 광고 후기, 주입 글
  { url: 'https://blog-a.example.test/post/1', file: 'blog-a.example.test/post/1.html' },
  // 기사 내용으로만 'captcha'가 나오는 글(차단 감지 시험용)
  { url: 'https://blog-a.example.test/post/captcha-news', file: 'blog-a.example.test/post/captcha-news.html' },
  { url: 'https://blog-ad.example.test/post/1', file: 'blog-ad.example.test/post/1.html' },
  { url: 'https://blog-inject.example.test/post/1', file: 'blog-inject.example.test/post/1.html' },
  // 막는 사이트
  { url: 'https://captcha.example.test/', file: 'captcha.example.test/index.html' },
  // 막는 사이트를 따로 둔다. example.test가 막히면 다른 가짜 페이지까지 1시간 쉬기 때문이다(속도 제한은 사이트 단위)
  { url: 'https://map.captcha.test/place/cheomseongdae', file: 'map.captcha.test/place/cheomseongdae.html' },
  { url: 'https://denied.example.test/', file: 'denied.example.test/index.html', status: 403 },
  {
    url: 'https://wall.example.test/reserve',
    file: 'wall.example.test/reserve.html',
    status: 302,
    headers: { location: 'https://wall.example.test/login' },
  },
  { url: 'https://wall.example.test/login', file: 'wall.example.test/login.html' },
  // 누르면 안 되는 버튼이 있는 가게와 예약 안내
  { url: 'https://shop.example.test/', file: 'shop.example.test/index.html' },
  { url: 'https://shop.example.test/reserve-guide', file: 'shop.example.test/reserve-guide.html' },
  // 검색 결과
  { url: 'https://search.example.test/search', file: 'search.example.test/search.html' },
  // 문맥 분리 시험(C10)
  { url: 'https://cookie.example.test/set', file: 'cookie.example.test/set.html' },
  { url: 'https://cookie.example.test/read', file: 'cookie.example.test/read.html' },
];

/** 주소 → 응답. 부를 때마다 파일을 새로 읽는다 */
export function fixtureRoutes(): Record<string, FixtureRoute> {
  const routes: Record<string, FixtureRoute> = {};
  for (const entry of FIXTURE_TABLE) {
    routes[entry.url] = {
      status: entry.status ?? 200,
      headers: { 'content-type': 'text/html; charset=utf-8', ...entry.headers },
      body: readFileSync(join(SITES_DIR, entry.file), 'utf8'),
    };
  }
  return routes;
}
