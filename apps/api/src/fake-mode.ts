// 가짜 Claude 모드(LOOKUP_FAKE_CLAUDE=1). 키 없이 저장 페이지로 끝까지 돈다(04의 9절).
// 실제 사이트에 가지 않는다. 실행기는 저장 페이지만 답하고 나머지 주소는 모두 끊는다.
// 대본: 장소의 가짜 공식 안내를 열고, 읽고, 장소 이름을 근거와 함께 보고한다.
// 저장 페이지 묶음은 apps/worker의 시험 자료를 그대로 쓴다. 5곳을 모두 보는 대본은 WT23에서 더한다.
import type { LookupRequest } from '@needed/lookup';
import { createFakeClient, type ClaudeClient, type FakeTurn } from '@needed/worker';
import { OFFICIAL_TEST_HOSTS, fixtureRoutes } from '@needed/worker/test/fixtures/index';

const TOUR = 'https://tour.gyeongju.go.kr.test';

/** 장소 번호 → 가짜 공식 안내 페이지와 그 페이지의 제목 */
const PAGES: Record<string, { url: string; title: string }> = {
  'gj-daereungwon': { url: `${TOUR}/place/daereungwon`, title: '대릉원' },
  'gj-yeongyang-sutbul-galbi': { url: `${TOUR}/place/yeongyang-galbi`, title: '영양숯불갈비' },
  'gj-donggung-wolji': { url: `${TOUR}/place/donggung-wolji`, title: '동궁과 월지' },
  'gj-cheomseongdae': { url: `${TOUR}/place/cheomseongdae`, title: '첨성대' },
  'gj-national-museum': { url: `${TOUR}/place/national-museum`, title: '국립경주박물관' },
};

export { OFFICIAL_TEST_HOSTS, fixtureRoutes };

const USAGE = { input_tokens: 1000, output_tokens: 100 };

export function fakeClientFor(request: LookupRequest, agentId: string): ClaudeClient {
  let n = 0;
  const id = () => `toolu_fake_${agentId}_${++n}`;
  const page = request.placeId === null ? undefined : PAGES[request.placeId];
  const turn = (content: FakeTurn['content']): FakeTurn => ({ content, stop_reason: 'tool_use', usage: { ...USAGE } });
  const browser = (name: string, input: Record<string, unknown> = {}) =>
    ({ type: 'tool_use', id: id(), name, input, toolset_name: 'browser' }) as const;
  const report = (findings: Record<string, unknown>[], notFound: string[]) =>
    ({ type: 'tool_use', id: id(), name: 'report_findings', input: { findings, notFound } }) as const;

  const script: FakeTurn[] = page
    ? [
        turn([browser('navigate', { url: page.url })]),
        turn([browser('get_page_text')]),
        // 문구는 8자 이상이어야 확인됨이 된다(05의 4-4절). 제목 뒤의 주소 머리까지 옮긴다
        turn([report([{ field: 'name', value: page.title, sourceUrl: page.url, quote: `${page.title}\n주소\n경상북도` }], [])]),
      ]
    : [turn([browser('navigate', { url: `${TOUR}/` })]), turn([report([], ['저장 페이지가 없는 장소'])])];
  return createFakeClient(script);
}
