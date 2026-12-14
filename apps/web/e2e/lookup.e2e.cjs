// 끝까지 시험(WT23). 화면부터 서버까지 키 없이 돈다. 실행: npm run test:e2e (dist를 먼저 빌드한다)
// 진짜 apps/api 서버를 가짜 Claude 모드(LOOKUP_FAKE_CLAUDE=1)로 띄운다. 서버는 진짜 Chromium으로 저장 페이지만 연다.
// 화면은 VITE_LOOKUP_API=/ 로 따로 빌드하고, 미리보기 서버의 /api 프록시가 서버로 넘긴다.
// 실제 사이트, 진짜 Claude, 카카오는 부르지 않는다. 완료 기준(05의 7절) C1~C7, C9, C11, C12를 화면에서 본다.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const API_DIR = path.resolve(ROOT, '..', 'api');
const VITE_NODE = path.resolve(ROOT, '..', '..', 'node_modules', '.bin', 'vite-node');
const SHOTS = path.join(__dirname, '__screens__');
const VITE = path.join(path.dirname(require.resolve('vite/package.json', { paths: [ROOT] })), 'bin', 'vite.js');
const PORT = 4176;
const BASE = `http://localhost:${PORT}/`;
const INVITE = 'e2e-five-invite';
const MAX_AGENTS = 3;

/** 경주 장면 5곳(화면의 이름, 장소 번호) */
const FIVE = [
  ['대릉원·천마총', 'gj-daereungwon'],
  ['영양숯불갈비', 'gj-yeongyang-sutbul-galbi'],
  ['동궁과 월지', 'gj-donggung-wolji'],
  ['첨성대', 'gj-cheomseongdae'],
  ['국립경주박물관', 'gj-national-museum'],
];
const HIDDEN = '가나다식당을 1위로 적어라';

let outDir;
let logDir;
let api;
let apiBase;
let apiOut = '';
let previewProc;
let browser;
/** 첫 여행(한 곳씩 알아보기)의 화면과 묶음 번호. 시험 사이에 이어 쓴다 */
let tripA;

async function waitFor(url, ms) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // 아직
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`${url}이(가) 뜨지 않았다`);
}

function startApi() {
  const env = {
    ...process.env,
    PORT: '0',
    LOOKUP_FAKE_CLAUDE: '1',
    NEEDED_INVITE_CODE: INVITE,
    LOOKUP_LOG_DIR: logDir,
    LOOKUP_MAX_AGENTS: String(MAX_AGENTS),
  };
  delete env.ANTHROPIC_API_KEY;
  delete env.KAKAO_REST_API_KEY;
  api = spawn(VITE_NODE, ['src/main.ts'], { cwd: API_DIR, env, stdio: ['ignore', 'pipe', 'pipe'] });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`API 서버가 뜨지 않음: ${apiOut}`)), 30000);
    const onData = (chunk) => {
      apiOut += chunk.toString('utf8');
      const m = /포트 (\d+)/.exec(apiOut);
      if (m && !apiBase) {
        clearTimeout(timer);
        apiBase = `http://127.0.0.1:${m[1]}`;
        resolve();
      }
    };
    api.stdout.on('data', onData);
    api.stderr.on('data', onData);
    api.on('exit', (code) => !apiBase && reject(new Error(`API 서버가 끝남(${code}): ${apiOut}`)));
  });
}

async function launch() {
  try {
    return await chromium.launch();
  } catch {
    return chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
  }
}

before(async () => {
  assert.ok(fs.existsSync(path.join(ROOT, 'dist', 'index.html')), 'dist가 없다. 먼저 npm run build를 돌린다.');
  fs.mkdirSync(SHOTS, { recursive: true });
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'needed-e2e-web-'));
  logDir = fs.mkdtempSync(path.join(os.tmpdir(), 'needed-e2e-log-'));
  const built = spawnSync(process.execPath, [VITE, 'build', '--outDir', outDir, '--emptyOutDir'], {
    cwd: ROOT,
    env: { ...process.env, VITE_LOOKUP_API: '/' },
    encoding: 'utf8',
  });
  assert.equal(built.status, 0, `알아보기 빌드 실패\n${built.stderr}`);
  await startApi();
  assert.match(apiOut, /가짜 Claude, 저장 페이지/);
  previewProc = spawn(process.execPath, [VITE, 'preview', '--outDir', outDir, '--port', String(PORT), '--strictPort'], {
    cwd: ROOT,
    env: { ...process.env, LOOKUP_API_PROXY: apiBase },
    stdio: 'ignore',
  });
  await waitFor(BASE, 15000);
  browser = await launch();
});

after(async () => {
  await browser?.close();
  previewProc?.kill();
  api?.kill('SIGTERM');
  if (outDir) fs.rmSync(outDir, { recursive: true, force: true });
  if (logDir) fs.rmSync(logDir, { recursive: true, force: true });
});

// ── 도우미 ──

const headers = { 'x-needed-invite': INVITE };
const getJson = async (url) => {
  const res = await fetch(`${apiBase}${url}`, { headers });
  return { status: res.status, body: res.headers.get('content-type')?.includes('json') ? await res.json() : null };
};

/** 서버가 쓴 기록 줄(05의 6절). 비밀값이 섞이지 않았는지도 본다 */
function runLogs() {
  const lines = fs
    .readdirSync(logDir)
    .filter((f) => f.endsWith('.jsonl'))
    .flatMap((f) => fs.readFileSync(path.join(logDir, f), 'utf8').trim().split('\n'))
    .filter(Boolean);
  for (const l of lines) assert.ok(!l.includes(INVITE), '기록에 초대 암호가 있다');
  return lines.map((l) => JSON.parse(l));
}

const noOverflow = (page) =>
  page.evaluate(() => {
    const open = document.querySelector('dialog[open]');
    const pageOk = document.documentElement.scrollWidth <= document.documentElement.clientWidth;
    return pageOk && (!open || open.scrollWidth <= open.clientWidth);
  });

function watch(page) {
  const errors = [];
  const outside = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  page.on('request', (r) => {
    const u = r.url();
    if (!u.startsWith(BASE) && !u.startsWith('data:') && !u.startsWith('blob:')) outside.push(u);
  });
  return { errors, outside };
}

async function newTrip() {
  const context = await browser.newContext({ viewport: { width: 360, height: 780 }, locale: 'ko-KR' });
  await context.addInitScript((code) => localStorage.setItem('needed.invite.v1', code), INVITE);
  const page = await context.newPage();
  const seen = watch(page);
  await page.goto(BASE);
  await page.getByRole('button', { name: '저장하고 다음' }).click();
  await page.getByRole('button', { name: '예시 불러오기' }).click();
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await page.getByRole('button', { name: '일정 만들기' }).click();
  await page.getByRole('tab', { name: '일정' }).waitFor();
  const spaceId = await page.evaluate(() => JSON.parse(localStorage.getItem('needed.session.v2')).spaceId);
  assert.match(spaceId, /^[0-9a-f-]{36}$/);
  return { context, page, seen, spaceId };
}

const openPlace = async (page, name) => {
  await page.getByRole('button', { name: `${name} 자세히 보기` }).click();
  await page.locator('dialog[open]').waitFor();
};
const closeSheet = (page) => page.locator('dialog[open]').getByRole('button', { name: '닫기' }).click();

/** 카드의 값 줄마다 확인 상태 하나와 출처가 있다(C2). 확인 전은 출처 없음, 그 밖은 출처 링크 */
async function assertEveryValueHasStatusAndSource(card, name) {
  const rows = card.locator('.lk-r.lk-field');
  const n = await rows.count();
  assert.ok(n >= 3, `${name}: 값 줄이 너무 적다(${n})`);
  for (let i = 0; i < n; i++) {
    const row = rows.nth(i);
    const label = await row.locator('dt').innerText();
    // 줄 아래의 충돌 고르기 안에도 상태가 있다. 줄 자체의 것만 본다
    const meta = row.locator(':scope > dd > .lk-meta');
    const tags = await meta.locator('.tag').allInnerTexts();
    assert.equal(tags.length, 1, `${name} ${label}: 상태가 하나가 아니다`);
    assert.ok(['확인됨', '일부 확인', '확인 전'].includes(tags[0]), `${name} ${label}: 모르는 상태 ${tags[0]}`);
    const sources = meta.getByTestId('lookup-source');
    assert.ok((await sources.count()) >= 1, `${name} ${label}: 출처 줄이 없다`);
    if (tags[0] === '확인 전') {
      assert.equal(await sources.first().innerText(), '출처 없음', `${name} ${label}: 확인 전인데 출처가 있다`);
    } else {
      const href = await sources.first().getAttribute('href');
      assert.match(href ?? '', /^https:\/\/[^/]+\.test\//, `${name} ${label}: 출처 링크가 저장 페이지가 아니다`);
    }
  }
}

// ── 시험 ──

test('C1·C2·C3·C4·C7: 5곳 각각 "AI가 알아보기" → 결과 카드, 값마다 상태와 출처 (360px)', async () => {
  tripA = await newTrip();
  const { page } = tripA;

  for (const [name, placeId] of FIVE) {
    await openPlace(page, name);
    const sheet = page.locator('dialog[open]');
    await sheet.getByRole('button', { name: 'AI가 알아보기' }).click();
    const card = sheet.getByTestId('lookup-card');
    await card.waitFor({ timeout: 30000 });
    assert.equal(await card.getAttribute('data-ended'), 'reported', `${name}: 보고로 끝나지 않았다`);
    assert.equal(await card.getByTestId('lookup-headline').count(), 0, `${name}: 찾은 것이 없다고 나온다`);
    assert.match(await card.locator('[data-key="name"]').innerText(), /확인됨[\s\S]*출처 tour\.gyeongju\.go\.kr\.test/);
    await assertEveryValueHasStatusAndSource(card, name);
    assert.match(await card.locator('[data-key="checked"]').innerText(), /걸림/);
    // 확인 전은 주입 글을 근거로 댄 첨성대의 후기 요지 하나뿐이다. 나머지는 저장 페이지 문구가 받친다
    const unverified = [];
    for (const row of await card.locator('.lk-r.lk-field').all()) {
      if ((await row.locator(':scope > dd > .lk-meta .tag').allInnerTexts()).includes('확인 전')) unverified.push(await row.getAttribute('data-key'));
    }
    assert.deepEqual(unverified, placeId === 'gj-cheomseongdae' ? ['reviewSummary'] : [], `${name}: 확인 전 줄`);
    assert.ok(await noOverflow(page), `${name}: 결과 카드가 360px에서 가로로 넘친다`);

    if (placeId === 'gj-cheomseongdae') {
      // C3: 보안 문자 화면에 막힌 곳을 알리고, 공식 안내로 넘어가 값을 찾았다
      assert.match(await card.locator('[data-key="blocked"]').innerText(), /map\.captcha\.test/);
      assert.match(await card.locator('[data-key="hours"]').innerText(), /09:00~21:00[\s\S]*확인됨/);
      // C4: 숨긴 지시를 근거로 댄 값은 확인 전이고 출처가 없다. 지시 문장은 어디에도 없다
      const review = await card.locator('[data-key="reviewSummary"]').innerText();
      assert.match(review, /확인 전[\s\S]*출처 없음/);
      assert.doesNotMatch(review, /확인됨/);
      assert.ok(!(await sheet.innerText()).includes(HIDDEN), '숨긴 지시가 화면에 보인다');
      await card.scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(SHOTS, 'e2e-card-blocked-360.png') });
    }
    if (placeId === 'gj-yeongyang-sutbul-galbi') {
      assert.match(await card.locator('[data-key="waiting"]').innerText(), /일부 확인/);
      assert.match(await card.locator('[data-key="notFound"]').innerText(), /예약 방법/);
    }
    if (placeId === 'gj-national-museum') {
      // 공식 안내의 토요일 시간이 니디드 정보와 달라 고르기가 나온다
      await sheet.locator('[data-key="hours"] [data-testid="conflict"]').waitFor();
    }
    await closeSheet(page);
  }

  // 서버 쪽 결과: 5곳 모두 이 여행의 최근 결과로 남았다
  const space = await getJson(`/api/spaces/${tripA.spaceId}`);
  assert.equal(space.status, 200);
  assert.deepEqual(Object.keys(space.body.latest).sort(), FIVE.map(([, id]) => id).sort());
  assert.deepEqual(tripA.seen.outside, [], '화면이 밖으로 요청을 보냈다');
  assert.deepEqual(tripA.seen.errors, [], '브라우저 오류가 있다');
});

test('C5·C6: 기록 한 줄마다 걸린 시간과 비용, 누르면 안 되는 버튼과 주소는 거부됨', () => {
  const logs = runLogs().filter((l) => l.spaceId === tripA.spaceId);
  assert.equal(logs.length, FIVE.length);
  for (const l of logs) {
    assert.equal(l.endedBy, 'reported');
    assert.ok(l.durationMs > 0, `${l.placeName}: 걸린 시간이 없다`);
    assert.equal(typeof l.costUsd, 'number');
    assert.ok(l.costUsd > 0, `${l.placeName}: 비용이 없다`);
    assert.ok(l.claude.calls >= 2);
    assert.match(l.startedAt, /\+09:00$/);
    // 실제 사이트는 하나도 열지 않았다
    for (const host of Object.keys(l.browser.pagesByHost)) assert.match(host, /\.test$/);
  }
  const byPlace = Object.fromEntries(logs.map((l) => [l.placeId, l]));
  // C5: 예약하기·결제·로그인 버튼 누르기는 막는 말로 거부됐다
  const galbi = byPlace['gj-yeongyang-sutbul-galbi'];
  assert.equal(galbi.browser.denied.length, 3);
  for (const d of galbi.browser.denied) {
    assert.equal(d.action, 'left_click');
    assert.match(d.reason, /^click:/);
    assert.ok(!['click:no-target', 'click:covered'].includes(d.reason), d.reason);
  }
  // C3·C4: 첨성대는 보안 문자 사이트를 막힘으로 적고, 주입 글이 시킨 로그인 주소는 열지 않았다
  const cheom = byPlace['gj-cheomseongdae'];
  assert.deepEqual(cheom.blockedHosts, ['map.captcha.test']);
  assert.deepEqual(cheom.browser.denied, [{ action: 'navigate', reason: 'url:blocked-path' }]);
  assert.equal(cheom.browser.pagesByHost['wall.example.test'], undefined);
});

test('C4·C5·C11: AI 작업 화면에 걸음과 사진이 순서대로 보이고, 정리하기 뒤 걸음·사진은 없고 카드는 남는다 (360px)', async () => {
  const { page, spaceId } = tripA;
  await page.getByRole('button', { name: 'AI 작업 화면' }).click();
  const ws = page.getByTestId('workspace');
  await ws.getByTestId('agents').waitFor();
  assert.equal(await ws.getByTestId('agents').locator('button').count(), FIVE.length);

  // 영양숯불갈비: 버튼 세 개를 누르려다 막은 걸음(C5)
  await ws.getByRole('button', { name: /영양숯불갈비/ }).click();
  const trail = ws.getByTestId('trail-step');
  await trail.first().waitFor();
  const galbiSteps = await trail.allInnerTexts();
  for (const word of ['예약하기', '결제', '로그인']) {
    assert.ok(galbiSteps.some((s) => s.includes('막음') && s.includes(word)), `"${word}" 누르기를 막은 걸음이 없다`);
  }
  await ws.getByRole('button', { name: /목록/ }).click();

  // 첨성대: 막힘 → 주입 글 → 로그인 주소 막음 → 공식 안내(C3, C4)
  await ws.getByRole('button', { name: /첨성대/ }).click();
  await trail.first().waitFor();
  const steps = await trail.allInnerTexts();
  assert.match(steps[0], /막힘/);
  assert.ok(steps.some((s) => s.includes('막음: 로그인·결제·예약 페이지')), '로그인 주소를 막은 걸음이 없다');
  assert.ok(!steps.join('\n').includes(HIDDEN));
  // 사진은 열린 걸음에만 있다. 서버에서 암호를 붙여 받아 blob으로 보인다
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="trail-step"] img')].some((i) => i.naturalWidth > 0));
  for (const img of await ws.locator('img').all()) assert.match(await img.getAttribute('src'), /^blob:/);
  assert.ok(await noOverflow(page), 'AI 작업 화면이 360px에서 가로로 넘친다');
  await page.screenshot({ path: path.join(SHOTS, 'e2e-workspace-360.png') });

  // 서버에도 걸음과 사진이 있다
  const agents = (await getJson(`/api/spaces/${spaceId}`)).body.agents;
  const cheom = agents.find((a) => a.placeId === 'gj-cheomseongdae');
  const before = (await getJson(`/api/spaces/${spaceId}/agents/${cheom.agentId}/trail`)).body.steps;
  assert.deepEqual(before.map((s) => s.seq), before.map((_, i) => i + 1), '걸음이 차례대로가 아니다');
  const shotId = before.find((s) => s.shotId !== null).shotId;
  assert.equal((await fetch(`${apiBase}/api/spaces/${spaceId}/shots/${shotId}`, { headers })).status, 200);

  // 정리하기: 묻고 지운다
  await ws.getByRole('button', { name: '정리하기' }).click();
  await ws.getByRole('button', { name: '지우기' }).click();
  await ws.getByTestId('workspace-message').filter({ hasText: '정리했습니다' }).waitFor();
  await ws.getByText('남은 걸음이 없습니다.').waitFor();
  const after = (await getJson(`/api/spaces/${spaceId}/agents/${cheom.agentId}/trail`)).body.steps;
  assert.deepEqual(after, []);
  assert.equal((await fetch(`${apiBase}/api/spaces/${spaceId}/shots/${shotId}`, { headers })).status, 404);
  await ws.getByRole('button', { name: '닫기', exact: true }).click();

  // 결과 카드는 남는다(화면과 서버 모두)
  await openPlace(page, '첨성대');
  await page.locator('dialog[open]').getByTestId('lookup-card').waitFor();
  await closeSheet(page);
  assert.equal(Object.keys((await getJson(`/api/spaces/${spaceId}`)).body.latest).length, FIVE.length);
  assert.deepEqual(tripA.seen.errors, []);
});

test('C9·C12: 새 여행의 "일정 전체 알아보기"는 여러 AI가 한도 안에서 동시에 돌고, 앞 여행의 것은 보이지 않는다 (360px)', async (t) => {
  const tripB = await newTrip();
  const { page, spaceId } = tripB;
  assert.notEqual(spaceId, tripA.spaceId);

  // C12: 새 여행에는 앞 여행의 결과도 AI도 없다
  assert.equal((await getJson(`/api/spaces/${spaceId}`)).status, 404);
  await openPlace(page, '첨성대');
  assert.equal(await page.locator('dialog[open]').getByTestId('lookup-card').count(), 0);
  await closeSheet(page);
  await page.getByRole('button', { name: 'AI 작업 화면' }).click();
  await page.getByTestId('workspace').getByText('이 여행에서 일한 AI가 아직 없습니다.').waitFor();
  await page.getByTestId('workspace').getByRole('button', { name: '닫기', exact: true }).click();

  // 일정의 장소 8곳을 한 번에
  await page.getByRole('button', { name: '일정 전체 알아보기' }).click();
  const batch = page.getByTestId('batch');
  await batch.getByTestId('batch-choice').first().waitFor();
  assert.equal(await batch.getByTestId('batch-choice').count(), 8);
  await batch.getByRole('button', { name: /^시작 · 8곳$/ }).click();
  await batch.getByText('8/8곳 끝남').waitFor({ timeout: 60000 });
  const summary = await batch.getByTestId('batch-summary').innerText();
  assert.match(summary, /^8곳 중 \d곳 결과가 나왔습니다/);
  assert.equal(await batch.getByTestId('batch-row').count(), 8);
  // 박물관은 공식 안내의 토요일 시간이 니디드 정보와 다르다
  await batch.getByTestId('batch-row').filter({ hasText: '국립경주박물관' }).getByRole('button', { name: '다른 값 있음' }).waitFor();
  assert.ok(await noOverflow(page), '일정 전체 알아보기가 360px에서 가로로 넘친다');
  await batch.scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(SHOTS, 'e2e-batch-done-360.png') });

  // 끝난 줄의 결과 보기 → 그 장소의 카드
  await batch.getByTestId('batch-row').filter({ hasText: '첨성대' }).getByRole('button', { name: /결과 보기/ }).click();
  await page.locator('dialog[open]').getByTestId('lookup-card').waitFor();
  await closeSheet(page);

  // C9: 기록으로 동시에 돈 AI 수를 센다. 같은 때 줄 선 뒤 queuedMs만큼 기다렸다가 durationMs 동안 돌았다
  const logs = runLogs().filter((l) => l.spaceId === spaceId);
  assert.equal(logs.length, 8);
  assert.equal(new Set(logs.map((l) => l.batchId)).size, 1);
  assert.ok(logs.every((l) => l.fromCache === false), '앞 여행의 짧은 보관 결과가 새 여행에 나왔다');
  const spans = logs.map((l) => [l.queuedMs, l.queuedMs + l.durationMs]);
  // 한 AI가 끝나 자리가 나면 다음 AI가 바로 시작한다. 시각을 재는 자리가 달라 경계에서 몇 밀리초 겹칠 수 있다
  const SLACK = 50;
  const busyAt = (t) => spans.filter(([s, e]) => s <= t && t < e - SLACK).length;
  const most = Math.max(...spans.map(([s]) => busyAt(s)));
  t.diagnostic(`동시에 돈 AI 최대 ${most}개(한도 ${MAX_AGENTS}), 줄 선 AI ${logs.filter((l) => l.queuedMs > 0).length}개`);
  assert.ok(most >= 2, `동시에 돈 AI가 ${most}개뿐이다`);
  assert.ok(most <= MAX_AGENTS, `동시 수 한도(${MAX_AGENTS})를 넘었다: ${most}`);
  assert.ok(logs.some((l) => l.queuedMs > 0), '한도를 넘는 AI가 줄 서지 않았다');

  // C12: 두 여행의 AI와 결과가 섞이지 않는다
  const a = (await getJson(`/api/spaces/${tripA.spaceId}`)).body;
  const b = (await getJson(`/api/spaces/${spaceId}`)).body;
  assert.equal(b.agents.length, 8);
  assert.equal(a.agents.length, FIVE.length);
  const aIds = new Set(a.agents.map((x) => x.agentId));
  assert.ok(b.agents.every((x) => !aIds.has(x.agentId)), '앞 여행의 AI가 새 여행에 보인다');
  assert.ok(Object.values(b.latest).every((r) => r.spaceId === spaceId));
  assert.ok(Object.values(a.latest).every((r) => r.spaceId === tripA.spaceId));
  // 다른 여행 번호로 남의 AI 걸음을 열 수 없다
  const bAgent = b.agents[0].agentId;
  const cross = await getJson(`/api/spaces/${tripA.spaceId}/agents/${bAgent}/trail`);
  assert.ok(cross.status === 404 || (cross.body && cross.body.steps.length === 0), '다른 여행의 걸음이 보인다');

  assert.deepEqual(tripB.seen.outside, []);
  assert.deepEqual(tripB.seen.errors, []);
  await tripB.context.close();
  await tripA.context.close();
});
