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
};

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
    return jsonRes(res, 404, { error: { code: 'not_found', message: '없는 주소입니다' } });
  });
  await new Promise((r) => apiServer.listen(0, '127.0.0.1', r));
  apiPort = apiServer.address().port;

  preview(outDir, ON_PORT, { LOOKUP_API_PROXY: `http://127.0.0.1:${apiPort}` });
  preview(path.join(ROOT, 'dist'), OFF_PORT, { LOOKUP_API_PROXY: `http://127.0.0.1:${apiPort}` });
  await waitFor(ON, 15000);
  await waitFor(OFF, 15000);
  browser = await launch();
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

/** 누르는 곳이 44px보다 작은 것 */
const smallTargets = (page, scope) =>
  page.evaluate(
    (sel) =>
      [...document.querySelectorAll(`${sel} button, ${sel} input, ${sel} a[href]`)]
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
