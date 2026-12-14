// 서버 시작(04의 9절). 설정은 환경 변수로만 받는다. 키와 암호는 화면 출력·기록에 쓰지 않는다.
// 실행: npm start --workspace @needed/api
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  createAgentPool,
  createAnthropicClient,
  createPlaywrightRunner,
  createRateLimiter,
  maxAgentsFromEnv,
  runBatch,
  sharedRateLimiter,
  type ClaudeClient,
} from '@needed/worker';
import type { LookupRequest } from '@needed/lookup';
import { loadPlaces } from './places';
import { createApp } from './server';
import { createSpaceStore } from './space-store';

const SWEEP_MS = 10 * 60_000;
const env = process.env;
const fake = env.LOOKUP_FAKE_CLAUDE === '1';
const apiKey = env.ANTHROPIC_API_KEY?.trim() ?? '';
const kakaoKey = env.KAKAO_REST_API_KEY?.trim() ?? '';
const port = env.PORT === undefined || env.PORT.trim() === '' ? 8787 : Number.parseInt(env.PORT, 10);

const fakeMode = fake ? await import('./fake-mode') : null;

// 프로세스에 하나: 풀, 속도 제한기, 브라우저, 저장소
const pool = createAgentPool({ maxAgents: maxAgentsFromEnv() });
// 가짜 모드는 저장 페이지만 열어 사이트 간격을 줄인다. 그래도 속도 제한기는 하나다
const limiter = fakeMode ? createRateLimiter({ minIntervalMs: 200 }) : sharedRateLimiter();
const runner = fakeMode ? createPlaywrightRunner({ routes: fakeMode.fixtureRoutes() }) : createPlaywrightRunner();
const store = createSpaceStore();
const anthropic: ClaudeClient | null = !fakeMode && apiKey !== '' ? createAnthropicClient({ apiKey }) : null;

const clientFor = (request: LookupRequest, agentId: string): ClaudeClient => {
  if (fakeMode) return fakeMode.fakeClientFor(request, agentId);
  if (anthropic) return anthropic;
  throw new Error('Claude를 쓸 수 없습니다');
};

const app = createApp({
  runBatch: (batch, ctx) =>
    runBatch(batch, {
      ...ctx,
      pool,
      runner,
      limiter,
      clientFor,
      // 가짜 모드는 바깥에 나가지 않는다. 카카오도 부르지 않는다
      kakao: !fakeMode && kakaoKey !== '' ? { key: kakaoKey } : undefined,
      gradeOptions: fakeMode ? { extraHosts: fakeMode.OFFICIAL_TEST_HOSTS } : undefined,
    }),
  pool,
  store,
  inviteCode: env.NEEDED_INVITE_CODE,
  places: loadPlaces(),
  aiAvailable: fakeMode !== null || anthropic !== null,
});

const server = createServer(app);
const sweep = setInterval(() => store.sweep(), SWEEP_MS);
sweep.unref();

server.listen(port, () => {
  const { port: actual } = server.address() as AddressInfo;
  const mode = fakeMode ? '가짜 Claude, 저장 페이지' : anthropic ? '진짜 Claude' : 'Claude 없음(no_ai)';
  const invite = (env.NEEDED_INVITE_CODE?.trim() ?? '') === '' ? ', 초대 암호 없음: 모든 요청 거절' : '';
  console.log(`니디드 API 서버 포트 ${actual} (${mode}${invite})`);
});

async function shutdown() {
  clearInterval(sweep);
  server.closeAllConnections();
  server.close();
  await runner.close().catch(() => undefined);
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());
