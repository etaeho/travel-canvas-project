// AI 알아보기 화면 시험. 실행: npm run test:e2e (dist를 먼저 빌드한다)
// 진짜 서버(apps/api) 대신 이 파일이 띄운 가짜 서버가 답한다. 미리보기 서버의 /api 프록시가 그리로 넘긴다.
// 그래서 SSE가 프록시를 거쳐 조금씩 흘러오는 것까지 본다. 실제 사이트와 Claude는 부르지 않는다.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(__dirname, '__screens__');
const VITE = path.join(path.dirname(require.resolve('vite/package.json', { paths: [ROOT] })), 'bin', 'vite.js');
const ON_PORT = 4174; // VITE_LOOKUP_API=/ 로 빌드한 화면
const OFF_PORT = 4175; // 보통 빌드(dist). 버튼이 없어야 한다
const ON = `http://localhost:${ON_PORT}/`;
const OFF = `http://localhost:${OFF_PORT}/`;
const INVITE = 'right-code';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const DAEREUNG = '대릉원·천마총';
const GALBI = '영양숯불갈비';

let outDir;
let apiServer;
let apiPort;
const previews = [];
let browser;

/** 가짜 서버. 시험마다 api.lookup을 바꿔 끼운다 */
const api = {
  requests: [],
  lookup: null,
  stop: null,
  /** 그 밖의 요청. 답했으면 true */
  route: null,
};
/** 작업 화면의 작은 사진. before()에서 브라우저로 찍어 둔다 */
let JPEG;

function sse(res, type, data) {
  res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
}
const jsonRes = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
};
const openStream = (res) => {
  res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' });
  res.flushHeaders();
};

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : null;
}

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

function preview(dir, port, env) {
  const p = spawn(process.execPath, [VITE, 'preview', '--outDir', dir, '--port', String(port), '--strictPort'], {
    cwd: ROOT,
    env: { ...process.env, ...env },
    stdio: 'ignore',
  });
  previews.push(p);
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
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'needed-lookup-web-'));
  const built = spawnSync(process.execPath, [VITE, 'build', '--outDir', outDir, '--emptyOutDir'], {
    cwd: ROOT,
    env: { ...process.env, VITE_LOOKUP_API: '/' },
    encoding: 'utf8',
  });
  assert.equal(built.status, 0, `알아보기 빌드 실패\n${built.stderr}`);

  apiServer = http.createServer(async (req, res) => {
    const body = req.method === 'POST' || req.method === 'DELETE' ? await readBody(req) : null;
    const entry = { method: req.method, url: req.url, invite: req.headers['x-needed-invite'] ?? null, body };
    api.requests.push(entry);
    if (req.url === '/api/health') return jsonRes(res, 200, { ok: true });
    if (entry.invite !== INVITE) return jsonRes(res, 401, { error: { code: 'bad_invite', message: '초대 암호가 맞지 않습니다' } });
    if (req.method === 'POST' && req.url === '/api/lookups' && api.lookup) return api.lookup(req, res, body);
    if (req.method === 'POST' && /\/agents\/[^/]+\/stop$/.test(req.url) && api.stop) return api.stop(req, res);
    if (api.route && (await api.route(req, res, body))) return;
    return jsonRes(res, 404, { error: { code: 'not_found', message: '없는 주소입니다' } });
  });
  await new Promise((r) => apiServer.listen(0, '127.0.0.1', r));
  apiPort = apiServer.address().port;

  preview(outDir, ON_PORT, { LOOKUP_API_PROXY: `http://127.0.0.1:${apiPort}` });
  preview(path.join(ROOT, 'dist'), OFF_PORT, { LOOKUP_API_PROXY: `http://127.0.0.1:${apiPort}` });
  await waitFor(ON, 15000);
  await waitFor(OFF, 15000);
  browser = await launch();
  const shotPage = await browser.newPage({ viewport: { width: 320, height: 200 } });
  await shotPage.setContent('<body style="margin:0;background:#d9ecf2;font:24px sans-serif;color:#0d5c75;display:grid;place-items:center;height:200px">경주시 관광 안내</body>');
  JPEG = await shotPage.screenshot({ type: 'jpeg', quality: 60 });
  await shotPage.close();
});

after(async () => {
  await browser?.close();
  for (const p of previews) p.kill();
  apiServer?.closeAllConnections?.();
  apiServer?.close();
  if (outDir) fs.rmSync(outDir, { recursive: true, force: true });
});

const fv = (value, status, url) => ({
  value,
  status,
  sourceUrl: status === 'unverified' ? null : url,
  quote: status === 'unverified' ? null : '문구',
  checkedAt: status === 'unverified' ? null : '2026-12-14T21:10:05+09:00',
});

function resultFor(request, agentId, over = {}) {
  return {
    lookupId: `l-${agentId}`,
    spaceId: 'x',
    agentId,
    request,
    tasks: ['place', 'reviews', 'booking'],
    fields: {
      name: fv(request.place.name, 'verified', 'https://www.gyeongju.go.kr/tour/page.do?mnu_uid=2292&very=long&query=string&that=should&wrap=nicely'),
      hours: fv({ hours: [{ days: [0, 1, 2, 3, 4, 5, 6], open: '09:00', close: '22:00' }], text: '09:00~22:00' }, 'verified', 'https://www.gyeongju.go.kr/tour/a'),
      address: fv('경상북도 경주시 황남동 계림로 14', 'unverified'),
      parking: fv('대릉원 공영주차장, 소형 2,000원', 'partial', 'https://map.kakao.com/place/123456789'),
      reviewSummary: fv('저녁 조명이 예쁨, 주말 오후 붐빔', 'partial', 'https://blog.naver.com/someone/223000000000'),
      waiting: 'not-applicable',
      booking: fv({ kind: 'walk-in', url: null }, 'verified', 'https://www.gyeongju.go.kr/tour/b'),
    },
    notFound: ['오늘 혼잡도'],
    blockedHosts: [{ host: 'map.naver.com', label: '네이버 지도', reason: 'captcha' }],
    conflicts: [],
    endedBy: 'reported',
    startedAt: '2026-12-14T21:08:25+09:00',
    finishedAt: '2026-12-14T21:10:05+09:00',
    durationMs: 100000,
    fromCache: false,
    ...over,
  };
}

const noOverflow = (page) =>
  page.evaluate(() => {
    const sheet = document.querySelector('dialog[open]');
    const pageOk = document.documentElement.scrollWidth <= window.innerWidth;
    return pageOk && (!sheet || sheet.scrollWidth <= sheet.clientWidth);
  });

/** 누르는 곳이 44px보다 작은 것. 체크·라디오는 감싼 label이 누르는 곳이다 */
const smallTargets = (page, scope) =>
  page.evaluate(
    (sel) =>
      [...document.querySelectorAll(`${sel} button, ${sel} input:not([type="checkbox"]):not([type="radio"]), ${sel} a[href]`)]
        .map((el) => ({ el, r: el.getBoundingClientRect() }))
        .filter(({ r }) => r.width > 0 && r.height > 0 && (r.height < 44 || r.width < 44))
        .map(({ el, r }) => `${el.tagName} "${(el.textContent || '').trim().slice(0, 20)}" ${Math.round(r.width)}x${Math.round(r.height)}`),
    scope,
  );

function watch(page, base) {
  const errors = [];
  const outside = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  // 401·503 응답은 브라우저가 "Failed to load resource"로 적는다. 시험이 일부러 낸 것이다
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  page.on('request', (r) => !r.url().startsWith(base) && !r.url().startsWith('data:') && !r.url().startsWith('blob:') && outside.push(r.url()));
  return { errors, outside };
}

/** 취향 → 예시 → 일정표 */
async function toPlan(page, base) {
  await page.goto(base);
  await page.getByRole('button', { name: '저장하고 다음' }).click();
  await page.getByRole('button', { name: '예시 불러오기' }).click();
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await page.getByRole('button', { name: '일정 만들기' }).click();
  await page.getByRole('tab', { name: '일정' }).waitFor();
}

const openPlace = async (page, name) => {
  await page.getByRole('button', { name: `${name} 자세히 보기` }).click();
  await page.locator('dialog[open]').waitFor();
};
const closeSheet = (page) => page.locator('dialog[open]').getByRole('button', { name: '닫기' }).click();

test('서버 주소 없이 빌드한 화면에는 알아보기 버튼이 없다', async () => {
  const context = await browser.newContext({ viewport: { width: 360, height: 780 }, locale: 'ko-KR' });
  const page = await context.newPage();
  const seen = watch(page, OFF);
  await toPlan(page, OFF);
  await openPlace(page, DAEREUNG);
  assert.equal(await page.getByRole('button', { name: 'AI가 알아보기' }).count(), 0);
  assert.equal(await page.getByTestId('lookup-panel').count(), 0);
  assert.equal(api.requests.filter((r) => r.url.startsWith('/api/')).length, 0, '버튼이 없는데 서버를 불렀다');
  assert.deepEqual(seen.errors, []);
  await context.close();
});

test('암호 묻기 → 틀림 → 맞음 → 진행 → 결과 카드 (360px)', async () => {
  api.requests.length = 0;
  let release;
  const gate = new Promise((r) => (release = r));
  api.lookup = async (_req, res, body) => {
    const request = body.items[0];
    openStream(res);
    sse(res, 'agent', { agentId: 'a1', placeName: request.place.name, state: 'running' });
    sse(res, 'started', { agentId: 'a1', lookupId: 'l1', deadlineAt: new Date(Date.now() + 180000).toISOString() });
    sse(res, 'progress', { event: { agentId: 'a1', kind: 'site', label: '경주시 관광 안내 확인 중', host: 'www.gyeongju.go.kr' } });
    await gate;
    sse(res, 'progress', { event: { agentId: 'a1', kind: 'site', label: '블로그 후기 2곳 읽는 중', host: 'blog.naver.com' } });
    sse(res, 'result', { agentId: 'a1', result: resultFor(request, 'a1') });
    sse(res, 'agent', { agentId: 'a1', placeName: request.place.name, state: 'done' });
    sse(res, 'batch-done', { done: 1, failed: 0, stopped: 0 });
    res.end();
  };

  const context = await browser.newContext({ viewport: { width: 360, height: 780 }, locale: 'ko-KR' });
  const page = await context.newPage();
  const seen = watch(page, ON);
  await toPlan(page, ON);
  await openPlace(page, DAEREUNG);
  const sheet = page.locator('dialog[open]');

  // 버튼은 facts 목록 위에 있다
  const button = sheet.getByRole('button', { name: 'AI가 알아보기' });
  await button.waitFor();
  const [btnBox, factsBox] = [await button.boundingBox(), await sheet.locator('dl.facts').boundingBox()];
  assert.ok(btnBox.y < factsBox.y, '버튼이 facts 목록 위에 있지 않다');

  // 처음에는 암호를 묻는다
  await button.click();
  await sheet.getByText('초대 암호를 넣어 주세요').waitFor();
  await sheet.getByLabel('초대 암호를 넣어 주세요').fill('wrong-code');
  await sheet.getByRole('button', { name: '확인' }).click();
  await sheet.getByRole('alert').filter({ hasText: '초대 암호가 맞지 않습니다' }).waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem('needed.invite.v1')), null, '틀린 암호를 기억했다');
  assert.ok(await noOverflow(page), '암호 묻기가 360px에서 가로로 넘친다');
  await page.screenshot({ path: path.join(SHOTS, 'lookup-invite-360.png') });

  await sheet.getByLabel('초대 암호를 넣어 주세요').fill(INVITE);
  await sheet.getByRole('button', { name: '확인' }).click();

  // 진행: 제목, 줄, 남은 시간, 멈추기
  const progress = sheet.getByTestId('lookup-progress');
  await progress.getByText('경주시 관광 안내 확인 중').waitFor();
  assert.match(await progress.innerText(), /AI가 알아보는 중… \(최대 3분\)/);
  await progress.getByText(/남은 시간 \d+분/).waitFor();
  assert.equal(await progress.getByRole('button', { name: '멈추기' }).count(), 1);
  assert.ok(await noOverflow(page), '진행 화면이 360px에서 가로로 넘친다');
  await page.screenshot({ path: path.join(SHOTS, 'lookup-progress-360.png') });

  release();
  const card = sheet.getByTestId('lookup-card');
  await card.waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem('needed.invite.v1')), INVITE, '맞은 암호를 기억하지 않았다');

  // 요청: 묶음 번호, 장소, 날짜, 앞 장소. 암호는 머리글로만
  const posts = api.requests.filter((r) => r.method === 'POST' && r.url === '/api/lookups');
  assert.equal(posts.length, 2);
  const sent = posts[1];
  assert.equal(sent.invite, INVITE);
  assert.match(sent.body.spaceId, UUID);
  assert.equal(sent.body.items.length, 1);
  assert.equal(sent.body.items[0].placeId, 'gj-daereungwon');
  assert.equal(sent.body.items[0].date, '2026-12-05');
  assert.equal(sent.body.items[0].from, null, '그날 첫 장소인데 앞 장소가 있다');
  assert.equal(sent.body.items[0].place.city, '경주');
  assert.ok(!posts.some((r) => r.url.includes(INVITE)));

  // 카드: 줄마다 상태와 출처. 확인 전은 확인됨으로 보이지 않는다
  const rows = card.getByTestId('lookup-row');
  const labels = await rows.locator('dt').allInnerTexts();
  assert.deepEqual(labels, ['이름', '영업시간', '주소', '주차', '후기 요지', '웨이팅', '예약', '못 찾은 것', '막혀서 못 본 곳', '알아본 시각']);
  const row = (key) => card.locator(`[data-key="${key}"]`);
  assert.match(await row('hours').innerText(), /09:00~22:00[\s\S]*확인됨[\s\S]*12-14 21:10[\s\S]*출처 gyeongju\.go\.kr/);
  assert.match(await row('address').innerText(), /확인 전[\s\S]*출처 없음/);
  assert.doesNotMatch(await row('address').innerText(), /확인됨/);
  assert.match(await row('parking').innerText(), /일부 확인/);
  assert.match(await row('reviewSummary').innerText(), /"저녁 조명이 예쁨, 주말 오후 붐빔"/);
  assert.match(await row('waiting').innerText(), /해당 없음/);
  assert.match(await row('notFound').innerText(), /오늘 혼잡도/);
  assert.match(await row('blocked').innerText(), /네이버 지도/);
  assert.match(await row('checked').innerText(), /12-14 21:10 · 1분 40초 걸림/);
  for (const a of await card.locator('a[href]').all()) {
    assert.equal(await a.getAttribute('target'), '_blank');
    assert.equal(await a.getAttribute('rel'), 'noopener noreferrer');
  }
  assert.equal(await card.getByTestId('lookup-headline').count(), 0);
  assert.ok(await noOverflow(page), '결과 카드가 360px에서 가로로 넘친다');
  assert.deepEqual(await smallTargets(page, '[data-testid="lookup-panel"]'), []);
  await card.scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(SHOTS, 'lookup-card-360.png') });

  // 시트를 닫았다 열어도 결과가 남는다. 서버를 다시 부르지 않는다
  await closeSheet(page);
  await openPlace(page, DAEREUNG);
  await page.locator('dialog[open]').getByTestId('lookup-card').waitFor();
  assert.equal(api.requests.filter((r) => r.url === '/api/lookups').length, 2);

  assert.deepEqual(seen.outside, [], '밖으로 나간 요청이 있다');
  assert.deepEqual(seen.errors, [], '브라우저 오류가 있다');
  await context.close();
});

test('멈추기: AI만 멈추고 그때까지 찾은 값을 보인다. 앞 장소가 요청에 들어간다', async () => {
  api.requests.length = 0;
  let stream;
  let request;
  api.lookup = async (_req, res, body) => {
    request = body.items[0];
    stream = res;
    openStream(res);
    sse(res, 'agent', { agentId: 'a2', placeName: request.place.name, state: 'running' });
    sse(res, 'started', { agentId: 'a2', lookupId: 'l2', deadlineAt: new Date(Date.now() + 180000).toISOString() });
  };
  api.stop = (_req, res) => {
    jsonRes(res, 200, { stopped: true });
    sse(stream, 'result', { agentId: 'a2', result: resultFor(request, 'a2', { endedBy: 'cancelled', fields: { name: fv(GALBI, 'verified', 'https://www.gyeongju.go.kr/tour/c') }, notFound: ['영업시간'], blockedHosts: [] }) });
    sse(stream, 'agent', { agentId: 'a2', placeName: GALBI, state: 'stopped' });
    sse(stream, 'batch-done', { done: 0, failed: 0, stopped: 1 });
    stream.end();
  };

  const context = await browser.newContext({ viewport: { width: 360, height: 780 }, locale: 'ko-KR' });
  await context.addInitScript((code) => localStorage.setItem('needed.invite.v1', code), INVITE);
  const page = await context.newPage();
  const seen = watch(page, ON);
  await toPlan(page, ON);
  await openPlace(page, GALBI);
  const sheet = page.locator('dialog[open]');
  await sheet.getByRole('button', { name: 'AI가 알아보기' }).click();
  // 암호를 기억하고 있으면 다시 묻지 않는다
  await sheet.getByTestId('lookup-progress').waitFor();
  assert.equal(await sheet.getByTestId('invite').count(), 0);
  await sheet.getByRole('button', { name: '멈추기' }).click();
  await sheet.getByTestId('lookup-headline').filter({ hasText: '멈췄습니다' }).waitFor();
  assert.ok(api.requests.some((r) => r.method === 'POST' && r.url.endsWith('/agents/a2/stop')));
  const from = request.from;
  assert.equal(from.name, DAEREUNG, '그날 바로 앞 장소가 아니다');
  assert.ok(from.mode === 'car' || from.mode === 'walk');
  assert.equal(typeof from.lat, 'number');
  assert.deepEqual(seen.errors, []);
  await context.close();
});

test('서버에 닿지 않거나 AI가 없으면 짧은 말을 보이고, 앱은 그대로 쓸 수 있다', async () => {
  const context = await browser.newContext({ viewport: { width: 360, height: 780 }, locale: 'ko-KR' });
  await context.addInitScript((code) => localStorage.setItem('needed.invite.v1', code), INVITE);
  const page = await context.newPage();
  const seen = watch(page, ON);
  await toPlan(page, ON);

  // 서버가 연결을 끊는다(꺼진 서버처럼 프록시가 오류를 낸다)
  api.lookup = (req) => req.socket.destroy();
  await openPlace(page, DAEREUNG);
  let sheet = page.locator('dialog[open]');
  await sheet.getByRole('button', { name: 'AI가 알아보기' }).click();
  await sheet.getByTestId('lookup-message').filter({ hasText: '지금은 알아보기를 쓸 수 없습니다' }).waitFor();
  assert.ok(await noOverflow(page));
  await page.screenshot({ path: path.join(SHOTS, 'lookup-unavailable-360.png') });
  await closeSheet(page);

  // Claude가 없는 서버(503 no_ai)
  api.lookup = (_req, res) => jsonRes(res, 503, { error: { code: 'no_ai', message: '지금은 알아보기를 쓸 수 없습니다' } });
  await openPlace(page, GALBI);
  sheet = page.locator('dialog[open]');
  await sheet.getByRole('button', { name: 'AI가 알아보기' }).click();
  await sheet.getByTestId('lookup-message').filter({ hasText: '지금은 알아보기를 쓸 수 없습니다' }).waitFor();
  // 다시 누를 수 있다
  assert.equal(await sheet.getByRole('button', { name: '다시 알아보기' }).count(), 1);
  await closeSheet(page);

  // 나머지 화면은 전과 같이 돈다
  await page.getByRole('tab', { name: '경비' }).click();
  await page.getByTestId('cost-total').waitFor();
  assert.deepEqual(seen.errors, []);
  await context.close();
});

test('일정 전체 알아보기와 AI 작업 화면, 정리하기 (360px)', async () => {
  api.requests.length = 0;
  let release;
  const gate = new Promise((r) => (release = r));
  let stream;
  let items = [];
  const ids = [];
  const agents = new Map(); // agentId → { placeName, state }
  let cleared = false;
  const steps = (agentId) =>
    cleared || agentId !== 'b0'
      ? []
      : [
          { agentId: 'b0', seq: 1, at: '2026-12-14T21:10:02+09:00', action: 'type', label: '"경주 대릉원" 검색', url: 'https://search.example.test/?q=x', siteLabel: '검색 사이트', outcome: 'done', typedQuery: '경주 대릉원', shotId: 'shot1' },
          { agentId: 'b0', seq: 2, at: '2026-12-14T21:10:09+09:00', action: 'navigate', label: '페이지 열기', url: 'https://www.gyeongju.go.kr/tour/page.do?mnu_uid=2292', siteLabel: '경주시 관광 안내', outcome: 'done', shotId: 'shot2' },
          { agentId: 'b0', seq: 3, at: '2026-12-14T21:10:15+09:00', action: 'left_click', label: '막음: 로그인 페이지', url: null, siteLabel: '네이버 지도', outcome: 'denied', shotId: null },
        ];
  const setAgent = (i, state) => {
    agents.set(ids[i], { placeName: items[i].place.name, state });
    sse(stream, 'agent', { agentId: ids[i], placeName: items[i].place.name, state });
  };
  api.lookup = async (_req, res, body) => {
    items = body.items;
    stream = res;
    openStream(res);
    items.forEach((_, i) => ids.push(`b${i}`));
    items.forEach((_, i) => setAgent(i, 'queued'));
    // 짧은 보관에서 꺼낸 결과: queued 다음에 result와 done만
    sse(res, 'result', { agentId: ids[2], result: resultFor(items[2], ids[2], { fromCache: true }) });
    setAgent(2, 'done');
    setAgent(0, 'running');
    setAgent(1, 'running');
    sse(res, 'progress', { event: { agentId: 'b0', kind: 'site', label: '경주시 관광 안내 확인 중', host: 'www.gyeongju.go.kr' } });
    sse(res, 'progress', { event: { agentId: 'b1', kind: 'blocked', label: '네이버 지도가 막아서 넘어갑니다', host: 'map.naver.com' } });
    for (const st of steps('b0')) sse(res, 'step', { step: st });
    await gate;
    for (let i = 0; i < items.length; i++) {
      if (i === 1 || i === 2) continue;
      if (i >= 2) setAgent(i, 'running');
      const conflict = items[i].placeId === 'gj-national-museum';
      const over = conflict
        ? { conflicts: [{ field: 'hours', ours: { value: [{ days: [6], open: '10:00', close: '18:00' }], status: 'verified', sources: [] }, found: fv({ hours: [{ days: [6], open: '09:00', close: '21:00' }], text: '토 09:00~21:00' }, 'verified', 'https://gyeongju.museum.go.kr/a') }] }
        : i === items.length - 1
          ? { fields: {}, endedBy: 'all-blocked', notFound: ['장소 정보'] }
          : {};
      sse(res, 'result', { agentId: ids[i], result: resultFor(items[i], ids[i], over) });
      setAgent(i, 'done');
    }
    sse(res, 'batch-done', { done: items.length - 1, failed: 0, stopped: 1 });
    res.end();
  };
  api.stop = (req, res) => {
    jsonRes(res, 200, { stopped: true });
    sse(stream, 'result', { agentId: 'b1', result: resultFor(items[1], 'b1', { endedBy: 'cancelled', fields: {} }) });
    setAgent(1, 'stopped');
  };
  api.route = async (req, res) => {
    const m = req.url.match(/^\/api\/spaces\/([^/]+)(\/.*)?$/);
    if (!m) return false;
    const rest = m[2] ?? '';
    if (req.method === 'GET' && rest === '') {
      jsonRes(res, 200, {
        spaceId: m[1],
        agents: [...agents].map(([agentId, a]) => ({ agentId, batchId: 'x', placeName: a.placeName, placeId: null, state: a.state, startedAt: null, finishedAt: null })),
        latest: {},
        lastUsedAt: 'x',
      });
      return true;
    }
    const trail = rest.match(/^\/agents\/([^/]+)\/trail$/);
    if (req.method === 'GET' && trail) return jsonRes(res, 200, { steps: steps(trail[1]) }), true;
    if (req.method === 'GET' && /^\/shots\/shot[12]$/.test(rest)) {
      res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'no-store' });
      res.end(cleared ? undefined : JPEG);
      return true;
    }
    if (req.method === 'DELETE' && rest === '/trail') {
      if ([...agents.values()].some((a) => a.state === 'running' || a.state === 'queued')) {
        jsonRes(res, 409, { error: { code: 'busy', message: '지금 일하는 AI가 끝난 뒤 정리할 수 있습니다' } });
      } else {
        cleared = true;
        jsonRes(res, 200, { ok: true });
      }
      return true;
    }
    return false;
  };

  const context = await browser.newContext({ viewport: { width: 360, height: 780 }, locale: 'ko-KR' });
  await context.addInitScript((code) => localStorage.setItem('needed.invite.v1', code), INVITE);
  const page = await context.newPage();
  const seen = watch(page, ON);
  await toPlan(page, ON);

  // 고르기: 일정의 장소 모두. 숙소는 한 번만
  await page.getByRole('button', { name: '일정 전체 알아보기' }).click();
  const batch = page.getByTestId('batch');
  const choices = batch.getByTestId('batch-choice');
  await choices.first().waitFor();
  const names = await choices.allInnerTexts();
  assert.equal(names.length, 8);
  assert.equal(names.filter((n) => n.includes('메종드클레어')).length, 1);
  assert.ok(await noOverflow(page), '고르기 화면이 360px에서 가로로 넘친다');
  await page.screenshot({ path: path.join(SHOTS, 'lookup-batch-choose-360.png'), fullPage: false });
  await batch.getByRole('button', { name: /^시작 · 8곳$/ }).click();

  // 진행: 장소마다 한 줄
  await batch.getByText('경주시 관광 안내 확인 중').waitFor();
  await batch.getByText('1/8곳 끝남').waitFor();
  const rows = batch.getByTestId('batch-row');
  assert.equal(await rows.count(), 8);
  assert.equal(await batch.getByText('기다리는 중').count(), 5);
  assert.equal(await batch.getByText('네이버 지도가 막아서 넘어갑니다').count(), 1);
  assert.equal(await batch.getByRole('button', { name: '모두 멈추기' }).count(), 1);
  const sent = api.requests.find((r) => r.url === '/api/lookups').body;
  assert.equal(sent.items.length, 8);
  assert.equal(new Set(sent.items.map((i) => i.placeId)).size, 8);
  assert.ok(await noOverflow(page), '진행 화면이 360px에서 가로로 넘친다');
  assert.deepEqual(await smallTargets(page, '[data-testid="batch"]'), []);
  await batch.scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(SHOTS, 'lookup-batch-progress-360.png') });

  // 알아보는 중에 AI 작업 화면을 연다: 걸음, 작은 사진, 정리하기는 막힘
  await page.getByRole('button', { name: 'AI 작업 화면' }).click();
  const ws = page.getByTestId('workspace');
  await ws.getByRole('button', { name: /대릉원·천마총/ }).click();
  const trail = ws.getByTestId('trail-step');
  await trail.nth(2).waitFor();
  assert.equal(await trail.count(), 3);
  assert.match(await trail.nth(0).innerText(), /21:10:02[\s\S]*검색 사이트[\s\S]*"경주 대릉원" 검색/);
  assert.match(await trail.nth(2).innerText(), /막음: 로그인 페이지/);
  assert.equal(await trail.nth(2).locator('img').count(), 0, '거부된 걸음에 사진이 있다');
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="trail-step"] img')].filter((i) => i.naturalWidth > 0).length === 2);
  for (const img of await ws.locator('img').all()) assert.match(await img.getAttribute('src'), /^blob:/);
  assert.equal(await ws.locator('a[download]').count(), 0, '내려받기 링크가 있다');
  assert.ok(await ws.getByRole('button', { name: '정리하기' }).isDisabled());
  await ws.getByText('지금 일하는 AI가 끝난 뒤 정리할 수 있습니다').waitFor();
  // 진행 중이면 최신 사진을 크게
  assert.equal(await ws.locator('img.lk-big').count(), 1);
  assert.ok(await noOverflow(page), 'AI 작업 화면이 360px에서 가로로 넘친다');
  await page.screenshot({ path: path.join(SHOTS, 'lookup-workspace-360.png') });
  await ws.getByRole('button', { name: /사진 크게 보기/ }).first().click();
  await ws.getByTestId('shot-zoom').waitFor();
  await ws.getByRole('button', { name: '닫기', exact: true }).click();

  // 한 곳 멈추기 → 나머지는 계속
  const galbiRow = rows.filter({ hasText: GALBI });
  await galbiRow.getByRole('button', { name: `${GALBI} 멈추기` }).click();
  await galbiRow.getByText('멈췄습니다').waitFor();
  release();
  await batch.getByTestId('batch-summary').waitFor();
  assert.equal(await batch.getByTestId('batch-summary').innerText(), '8곳 중 6곳 결과가 나왔습니다. 2곳은 찾은 것이 없습니다.');
  await batch.getByText('8/8곳 끝남').waitFor();
  assert.equal(await batch.getByRole('button', { name: '다른 값 있음' }).count(), 1);
  assert.equal(await batch.getByRole('button', { name: '모두 멈추기' }).count(), 0);
  assert.ok(await noOverflow(page));
  await batch.scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(SHOTS, 'lookup-batch-done-360.png') });

  // 결과 보기 → 그 장소의 카드
  await rows.filter({ hasText: DAEREUNG }).getByRole('button', { name: '끝남 · 결과 보기' }).click();
  const sheet = page.locator('dialog[open]');
  await sheet.getByTestId('lookup-card').waitFor();
  assert.match(await sheet.locator('#sheet-title').innerText(), /대릉원/);
  await closeSheet(page);

  // 다 끝난 뒤 정리하기: 묻고, 지우고, 걸음이 빈다. 결과 카드는 남는다
  await page.getByRole('button', { name: 'AI 작업 화면' }).click();
  await ws.getByRole('button', { name: /대릉원·천마총/ }).click();
  await trail.nth(2).waitFor();
  const clearBtn = ws.getByRole('button', { name: '정리하기' });
  await page.waitForFunction(() => !document.querySelector('[data-testid="workspace"] .lk-row .btn.small:not(.ghost)')?.disabled);
  await clearBtn.click();
  await ws.getByText('이 여행의 AI 작업 기록과 사진을 지울까요? 결과 카드는 남습니다.').waitFor();
  await ws.getByRole('button', { name: '지우기' }).click();
  await ws.getByTestId('workspace-message').filter({ hasText: '정리했습니다' }).waitFor();
  await ws.getByText('남은 걸음이 없습니다.').waitFor();
  assert.ok(api.requests.some((r) => r.method === 'DELETE' && r.url.endsWith('/trail')));
  await ws.getByRole('button', { name: '닫기', exact: true }).click();
  await openPlace(page, DAEREUNG);
  await page.locator('dialog[open]').getByTestId('lookup-card').waitFor();

  assert.deepEqual(seen.outside, [], '밖으로 나간 요청이 있다');
  assert.deepEqual(seen.errors, [], '브라우저 오류가 있다');
  await context.close();
});

test('충돌 값 고르기: 새 값으로 다시 짜고, 다시 열어도 남고, 니디드 정보로 돌린다 (360px)', async () => {
  api.requests.length = 0;
  const museum = require('../../../data/gyeongju/places.json').find((p) => p.id === 'gj-national-museum');
  const SAT_LATE = {
    hours: [
      { days: [0, 1, 2, 3, 4, 5], open: '10:00', close: '18:00' },
      { days: [6], open: '09:00', close: '21:00' },
    ],
    text: '일~금 10:00~18:00, 토 09:00~21:00',
  };
  let latest = null;
  api.lookup = async (_req, res, body) => {
    const request = body.items[0];
    const r = resultFor(request, 'c1', {
      fields: { name: fv(request.place.name, 'verified', 'https://gyeongju.museum.go.kr/a'), hours: fv(SAT_LATE, 'verified', 'https://gyeongju.museum.go.kr/kor/html/sub01/0101.html') },
      notFound: [],
      blockedHosts: [],
      conflicts: [
        {
          field: 'hours',
          ours: { value: museum.hours, status: museum.verification.status, sources: museum.verification.sources },
          found: fv(SAT_LATE, 'verified', 'https://gyeongju.museum.go.kr/kor/html/sub01/0101.html'),
        },
      ],
    });
    latest = r;
    openStream(res);
    sse(res, 'agent', { agentId: 'c1', placeName: request.place.name, state: 'running' });
    sse(res, 'result', { agentId: 'c1', result: r });
    sse(res, 'agent', { agentId: 'c1', placeName: request.place.name, state: 'done' });
    sse(res, 'batch-done', { done: 1, failed: 0, stopped: 0 });
    res.end();
  };
  api.route = async (req, res) => {
    const m = req.url.match(/^\/api\/spaces\/([^/]+)$/);
    if (req.method !== 'GET' || !m) return false;
    if (!latest) jsonRes(res, 404, { error: { code: 'not_found', message: '없음' } });
    else jsonRes(res, 200, { spaceId: m[1], agents: [], latest: { 'gj-national-museum': latest }, lastUsedAt: 'x' });
    return true;
  };

  const context = await browser.newContext({ viewport: { width: 360, height: 780 }, locale: 'ko-KR' });
  await context.addInitScript((code) => localStorage.setItem('needed.invite.v1', code), INVITE);
  const page = await context.newPage();
  const seen = watch(page, ON);
  await toPlan(page, ON);
  const museumItem = page.locator('[data-testid="item"][data-place="gj-national-museum"]');
  assert.equal(await museumItem.getByText('직접 고른 값').count(), 0);
  const before = await page.evaluate(() => JSON.parse(localStorage.getItem('needed.session.v2')).placeOverrides);
  assert.deepEqual(before, {});

  await openPlace(page, '국립경주박물관');
  let sheet = page.locator('dialog[open]');
  await sheet.getByRole('button', { name: 'AI가 알아보기' }).click();
  const chooser = sheet.getByTestId('conflict');
  await chooser.waitFor();
  // 카드의 영업시간 줄 바로 아래에 있다
  assert.equal(await sheet.locator('[data-key="hours"] [data-testid="conflict"]').count(), 1);
  assert.match(await chooser.locator('legend').innerText(), /^영업시간이 다릅니다$/);
  assert.match(await chooser.innerText(), /니디드 정보[\s\S]*매일 10:00~18:00[\s\S]*확인됨[\s\S]*새로 찾은 값[\s\S]*토 09:00~21:00[\s\S]*확인됨[\s\S]*12-14 21:10/);
  const apply = chooser.getByRole('button', { name: '이 값으로 일정 다시 짜기' });
  // 고르지 않으면 아무것도 바뀌지 않는다
  assert.ok(await apply.isDisabled());
  await chooser.getByRole('radio', { name: /새로 찾은 값/ }).check();
  await apply.click();
  await chooser.getByText('직접 고른 값').waitFor();
  assert.match(await page.getByTestId('notice').innerText(), /국립경주박물관 영업시간을 직접 고른 값으로 바꿔 일정을 다시 짰습니다/);
  // 시트의 장소 정보도 고른 값으로 보인다
  assert.match(await sheet.locator('dl.facts').innerText(), /토 09:00~21:00/);
  assert.ok(await noOverflow(page), '충돌 값 고르기가 360px에서 가로로 넘친다');
  await chooser.scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(SHOTS, 'lookup-conflict-360.png') });
  await closeSheet(page);
  await museumItem.getByText('직접 고른 값').waitFor();

  // 다시 열어도(새로 고침) 고른 값이 남는다. 결과 카드는 서버의 최근 결과로 다시 보인다
  await page.reload();
  await page.getByRole('tab', { name: '일정' }).waitFor();
  await museumItem.getByText('직접 고른 값').waitFor();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('needed.session.v2')).placeOverrides);
  assert.deepEqual(saved['gj-national-museum'].hours.value, SAT_LATE.hours);
  await openPlace(page, '국립경주박물관');
  sheet = page.locator('dialog[open]');
  await sheet.getByTestId('conflict').waitFor();
  assert.ok(await sheet.getByRole('radio', { name: /새로 찾은 값/ }).isChecked());

  // 니디드 정보로 돌린다
  await sheet.getByRole('radio', { name: /니디드 정보/ }).check();
  await sheet.getByRole('button', { name: '이 값으로 일정 다시 짜기' }).click();
  assert.match(await page.getByTestId('notice').innerText(), /국립경주박물관 영업시간을 니디드 정보로 돌려 일정을 다시 짰습니다/);
  await closeSheet(page);
  assert.equal(await museumItem.getByText('직접 고른 값').count(), 0);
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('needed.session.v2')).placeOverrides), {});

  assert.deepEqual(seen.outside, [], '밖으로 나간 요청이 있다');
  assert.deepEqual(seen.errors, [], '브라우저 오류가 있다');
  await context.close();
});
