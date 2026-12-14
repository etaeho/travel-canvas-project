// 비용·시간 기록 시험. 임시 폴더에 써 보고 읽어 본다.
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LookupRequest, RunLog } from '@needed/lookup';
import { PRICES, type ModelPrice } from '../../src/log/prices';
import { costUsd, createRunLog, defaultLogDir, writeRunLog } from '../../src/log/run-log';

const request: LookupRequest = {
  placeId: 'gj-cheomseongdae',
  place: { name: '첨성대', category: 'sight', city: '경주', address: null, lat: null, lng: null },
  date: '2026-12-05',
  from: null,
};

/** 손으로 돌리는 시계 */
function clock(startIso: string) {
  let t = Date.parse(startIso);
  return { now: () => new Date(t), advance: (ms: number) => void (t += ms) };
}

function newLog(c = clock('2026-12-05T01:00:00Z')) {
  return {
    c,
    log: createRunLog({
      request,
      tasks: ['place', 'reviews'],
      spaceId: '11111111-1111-4111-8111-111111111111',
      batchId: 'batch-1',
      agentId: 'agent-1',
      lookupId: 'lookup-1',
      now: c.now,
    }),
  };
}

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'needed-runlog-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const readLines = (file: string): RunLog[] =>
  readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as RunLog);

describe('기록', () => {
  it('① 토큰 합계와 호출 수, 응답한 모델을 모은다', () => {
    const { log } = newLog();
    log.markRunning();
    log.addUsage({ input_tokens: 1000, output_tokens: 200 }, 'claude-opus-5-5', 'tool_use');
    log.addUsage({ input_tokens: 1500, output_tokens: 300, cache_read_input_tokens: 800 }, 'claude-opus-5-5', 'tool_use');
    log.addUsage({ input_tokens: 10, output_tokens: 5 }, 'claude-opus-4-8', 'end_turn');
    const r = log.finish('reported');
    expect(r.claude).toEqual({
      calls: 3,
      inputTokens: 2510,
      outputTokens: 505,
      models: ['claude-opus-5-5', 'claude-opus-4-8'],
      refusals: 0,
    });
  });

  it('거절 수를 센다', () => {
    const { log } = newLog();
    log.addUsage({ input_tokens: 10, output_tokens: 0 }, 'claude-opus-5-5', 'refusal');
    expect(log.finish('refused').claude.refusals).toBe(1);
  });

  it('② 단가가 없으면 costUsd가 null이다', () => {
    const usage = [{ model: 'claude-unknown-model', usage: { input_tokens: 100, output_tokens: 10 } }];
    expect(costUsd(usage, PRICES)).toBeNull();
    const nullPrice: Record<string, ModelPrice> = {
      'claude-opus-5-5': { inputPerMTok: null, outputPerMTok: null, cacheReadPerMTok: null, cacheWritePerMTok: null },
    };
    expect(costUsd([{ model: 'claude-opus-5-5', usage: { input_tokens: 1, output_tokens: 1 } }], nullPrice)).toBeNull();

    const { log } = newLog();
    log.addUsage({ input_tokens: 100, output_tokens: 10 }, 'claude-unknown-model', 'end_turn');
    expect(log.finish('reported').costUsd).toBeNull();
  });

  it('단가가 있으면 토큰 수 × 단가', () => {
    const price: Record<string, ModelPrice> = {
      m: { inputPerMTok: 4, outputPerMTok: 20, cacheReadPerMTok: 0.2, cacheWritePerMTok: 5 },
    };
    const cost = costUsd(
      [{ model: 'm', usage: { input_tokens: 1_000_000, output_tokens: 100_000, cache_read_input_tokens: 1_000_000, cache_creation_input_tokens: 200_000 } }],
      price,
    );
    expect(cost).toBeCloseTo(4 + 2 + 0.2 + 1, 10);
    expect(costUsd([], price)).toBe(0);
  });

  it('③ 취소로 끝나도 한 줄을 쓴다', () => {
    const { log, c } = newLog();
    log.markRunning();
    log.addAction();
    c.advance(1500);
    const r = log.finish('cancelled');
    const file = writeRunLog(r, dir);
    const lines = readLines(file);
    expect(lines).toHaveLength(1);
    expect(lines[0]?.endedBy).toBe('cancelled');
    expect(lines[0]?.durationMs).toBe(1500);
    // 같은 날 두 번째 줄은 같은 파일에 붙는다
    writeRunLog(newLog().log.finish('error'), dir);
    expect(readLines(file)).toHaveLength(2);
    expect(readdirSync(dir)).toEqual(['runs-2026-12-05.jsonl']);
  });

  it('파일 이름은 한국 날짜별이다', () => {
    const { log } = newLog(clock('2026-12-05T16:30:00Z')); // 한국 시간 12-06 01:30
    const file = writeRunLog(log.finish('reported'), dir);
    expect(file.endsWith('runs-2026-12-06.jsonl')).toBe(true);
  });

  it('④ 줄 선 시간은 queuedMs에만 들어간다', () => {
    const { log, c } = newLog();
    c.advance(4000); // 줄 서서 기다림
    log.markRunning();
    c.advance(2500); // 일함
    const r = log.finish('reported');
    expect(r.queuedMs).toBe(4000);
    expect(r.durationMs).toBe(2500);
    expect(r.startedAt).toBe('2026-12-05T10:00:04+09:00');
    expect(r.finishedAt).toBe('2026-12-05T10:00:06+09:00');
  });

  it('줄 서다 멈추면 일한 시간은 0이다', () => {
    const { log, c } = newLog();
    c.advance(3000);
    const r = log.finish('cancelled');
    expect(r.queuedMs).toBe(3000);
    expect(r.durationMs).toBe(0);
  });

  it('동작, 거부, 호스트별 페이지, 막힌 호스트, 떨어진 값을 모은다', () => {
    const { log } = newLog();
    log.markRunning();
    log.addAction();
    log.addAction();
    log.addDenied('left_click', 'click:blocked-word:결제');
    log.addPage('https://tour.gyeongju.go.kr.test/place/cheomseongdae');
    log.addPage('https://tour.gyeongju.go.kr.test/');
    log.addPage('https://blog-a.example.test/post/1?utm=x');
    log.addBlocked('captcha.example.test');
    log.addBlocked('captcha.example.test');
    log.setDroppedFindings(2);
    const r = log.finish('reported');
    expect(r.browser).toEqual({
      actions: 2,
      denied: [{ action: 'left_click', reason: 'click:blocked-word:결제' }],
      pagesByHost: { 'tour.gyeongju.go.kr.test': 2, 'blog-a.example.test': 1 },
    });
    expect(r.blockedHosts).toEqual(['captcha.example.test']);
    expect(r.droppedFindings).toBe(2);
    expect(r).toMatchObject({
      lookupId: 'lookup-1',
      spaceId: '11111111-1111-4111-8111-111111111111',
      batchId: 'batch-1',
      agentId: 'agent-1',
      placeId: 'gj-cheomseongdae',
      placeName: '첨성대',
      tasks: ['place', 'reviews'],
      fromCache: false,
    });
  });

  it('⑤ 기록에 키, 초대 암호, 쿠키 값이 없다', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-fake-key-000');
    vi.stubEnv('NEEDED_INVITE_CODE', 'fake-invite-777');
    vi.stubEnv('KAKAO_REST_API_KEY', 'fake-kakao-999');
    const { log } = newLog();
    log.markRunning();
    // 쿠키·검색어가 붙은 주소를 넣어도 호스트만 남는다
    log.addPage('https://cookie.example.test/read?session=needed_test%3Dplanted&q=secret-query');
    // 실수로 이유에 비밀값이 섞여도 쓸 때 지운다
    log.addDenied('type', 'input:not-search sk-ant-fake-key-000 fake-invite-777');
    log.addUsage({ input_tokens: 1, output_tokens: 1 }, 'claude-opus-5-5', 'end_turn');
    const file = writeRunLog(log.finish('reported'), dir);
    const text = readFileSync(file, 'utf8');
    for (const secret of ['sk-ant-fake-key-000', 'fake-invite-777', 'fake-kakao-999', 'planted', 'secret-query', 'session']) {
      expect(text, secret).not.toContain(secret);
    }
    expect(text).toContain('cookie.example.test');
  });

  it('기록 폴더 기본값', () => {
    vi.stubEnv('LOOKUP_LOG_DIR', '');
    expect(defaultLogDir().replace(/\\/g, '/')).toMatch(/apps\/worker\/\.logs$/);
    vi.stubEnv('LOOKUP_LOG_DIR', '/tmp/needed-logs');
    expect(defaultLogDir()).toBe('/tmp/needed-logs');
  });
});
