// 가짜 Claude 모드(LOOKUP_FAKE_CLAUDE=1). 키 없이 저장 페이지로 끝까지 돈다(04의 9절).
// 실제 사이트에 가지 않는다. 실행기는 저장 페이지만 답하고 나머지 주소는 모두 끊는다.
// 대본과 저장 페이지는 apps/worker/src/fixtures에 있다(WT23에서 시험 폴더에서 옮김).
// 경주 장면 5곳은 장소마다 다른 대본으로 돈다. 차단, 주입 글, 누르면 안 되는 버튼, 충돌을 함께 보인다.
import type { LookupRequest } from '@needed/lookup';
import type { ClaudeClient } from '@needed/worker';
import { OFFICIAL_TEST_HOSTS, fixtureRoutes } from '@needed/worker/src/fixtures/index';
import { gyeongjuFiveClient } from '@needed/worker/src/fixtures/gyeongju-five';

export { OFFICIAL_TEST_HOSTS, fixtureRoutes };

export function fakeClientFor(request: LookupRequest, agentId: string): ClaudeClient {
  return gyeongjuFiveClient(request, agentId);
}
