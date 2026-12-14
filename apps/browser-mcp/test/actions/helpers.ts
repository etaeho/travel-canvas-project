// 동작 시험 도우미. 가짜 시계로 사이트 간격을 센다.
import { makeHarness, type Harness } from '../browser/helpers';

export interface ClockHarness extends Harness {
  /** 사이트 간격으로 기다린 시간들 */
  sleeps: number[];
}

export function makeClockHarness(): ClockHarness {
  let now = Date.UTC(2026, 11, 15, 1, 0, 0);
  const sleeps: number[] = [];
  const h = makeHarness({
    deps: {
      now: () => now,
      sleep: async (ms) => {
        sleeps.push(ms);
        now += ms;
      },
    },
  });
  return Object.assign(h, { sleeps });
}

/** 시험 코드가 사람처럼 로그인한다 */
export async function loginAsHuman(page: import('playwright').Page): Promise<void> {
  await page.goto('https://shop.example.test/login');
  await page.fill('input[name=username]', 'tester-id');
  await page.fill('input[name=password]', 'PW-7f3a9c');
  await page.click('button[type=submit]');
  await page.waitForLoadState('load');
}
