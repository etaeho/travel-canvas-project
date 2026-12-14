// 시험에서만 코드로 넣는 것(05의 2-1절 TestDeps). 인자·환경 변수로는 받지 않는다.
import type { Resolve, RouteTable } from '@needed/browser-core';

export interface TestDeps {
  /** 가짜 사이트. 주면 바깥으로 나가지 않는다 */
  routes?: RouteTable;
  /** 가짜 이름 풀이 */
  resolve?: Resolve;
  /** 가짜 시계 */
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  askTimeoutMs?: number;
}
