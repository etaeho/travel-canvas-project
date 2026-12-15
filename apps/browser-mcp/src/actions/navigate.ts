// navigate(05의 4-2절).
import { classifyUrl, type RateLimiter } from '@needed/browser-core';
import type { Space } from '../browser/space';
import { openPage } from '../page/read';
import type { ToolOutcome } from '../types';
import { SAY, errorOutcome, judgePage, outcome, restingUntil, runAiAction } from './common';

export async function navigate(space: Space, url: string, limiter: RateLimiter): Promise<ToolOutcome> {
  try {
    const page = openPage(space);
    // 1. 주소의 뜻
    const cls = classifyUrl(url);
    if (cls === 'scheme') return await outcome(space, 'refused', 'scheme', { say: SAY.scheme() });
    if (cls === 'private-address') return await outcome(space, 'refused', 'private-address', { say: SAY.privateAddress() });
    if (cls === 'bad-url') return await outcome(space, 'refused', 'bad-url');
    if (cls === 'logout') return await outcome(space, 'needs_user', 'logout', { say: SAY.logout(space) });
    if (cls === 'final-step') {
      return await outcome(space, 'needs_user', 'final-step', { say: SAY.finalStepPage(space), data: { stoppedAt: url } });
    }
    // 다른 사이트에서 읽은 값을 주소에 담아 보내지 않는다(검수 지적 7)
    if (space.foreignToken(url, [url]) !== null) {
      return await outcome(space, 'needs_user', 'cross-site-data', { say: SAY.crossSiteUrl(space) });
    }
    // 2. 쉬는 사이트
    const host = new URL(url).hostname.toLowerCase();
    if (limiter.isBlocked(host)) {
      return await outcome(space, 'blocked', 'site-resting', { say: SAY.resting(restingUntil(limiter, host)) });
    }
    // 3. 연다. 사이트 간격, 내부망, 넘기기는 요청 검사가 본다
    const stopped = await runAiAction(space, limiter, async () => {
      await page.goto(url, { waitUntil: 'load' });
    });
    if (stopped) return stopped;
    // 4. 끝난 페이지
    const judged = await judgePage(space, limiter);
    if (judged) return judged;
    return await outcome(space, 'ok', undefined, { data: { status: space.lastStatus } });
  } catch (error) {
    return errorOutcome(space, error);
  }
}
