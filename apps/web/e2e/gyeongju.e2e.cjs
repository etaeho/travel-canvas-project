// 경주 장면을 처음부터 끝까지 누른다. 실행: npm run test:e2e (먼저 빌드한다)
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(__dirname, '__screens__');
const PORT = 4173;
const URL = `http://localhost:${PORT}/`;
const GALBI = 'gj-yeongyang-sutbul-galbi';
// The example trip comes from the data file. Count its picks from there.
const EXAMPLE = require('../../../data/gyeongju/trip-2026-12-05.json').request;
const EXAMPLE_PICKS = new Set([...EXAMPLE.fixed.map((f) => f.placeId), ...EXAMPLE.mustVisit]).size;

let server;
let browser;

async function waitForServer(ms) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try {
      const res = await fetch(URL);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`vite preview did not start on ${URL}`);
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
  const viteBin = path.join(path.dirname(require.resolve('vite/package.json', { paths: [ROOT] })), 'bin', 'vite.js');
  server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort'], {
    cwd: ROOT,
    stdio: 'ignore',
  });
  await waitForServer(15000);
  browser = await launch();
});

after(async () => {
  await browser?.close();
  server?.kill();
});

const noOverflow = (page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

const totals = async (page) => ({
  walk: await page.getByTestId('total-walk').innerText(),
  drive: await page.getByTestId('total-drive').innerText(),
  cost: await page.getByTestId('total-cost').innerText(),
});

const PLACES = require('../../../data/gyeongju/places.json');
const hashOf = (page) => page.evaluate(() => window.location.hash);
const heading = (page, name) => page.getByRole('heading', { name }).waitFor();
const H_PREFS = '어떤 여행을 좋아하나요?';
const H_TRIP = '어디로, 언제, 누구와?';
const H_PICKS = '꼭 가고 싶은 곳이 있나요?';

/** Prefs → trip → picks → itinerary, with the answers a new visitor starts from. */
async function answerQuestions(page) {
  await heading(page, H_PREFS);
  await page.getByRole('button', { name: '저장하고 다음' }).click();
  await heading(page, H_TRIP);
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await heading(page, H_PICKS);
  await page.getByRole('button', { name: '일정 만들기' }).click();
  await page.getByRole('tab', { name: '일정' }).waitFor();
}

function watch(page) {
  const errors = [];
  const outside = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('request', (r) => !r.url().startsWith(URL) && !r.url().startsWith('data:') && outside.push(r.url()));
  return { errors, outside };
}

test('처음 여는 사람: 빈 조건에서 시작해 일정까지 간다', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ko-KR' });
  const page = await context.newPage();
  const seen = watch(page);
  await page.goto(URL);

  // 1. 취향: 웨이팅은 묻지 않는다. 좋아하는 것은 한 번만 묻는다.
  await heading(page, H_PREFS);
  assert.equal(await hashOf(page), '#prefs');
  assert.equal(await page.locator('#pref-walk').inputValue(), '10');
  assert.equal(await page.locator('#pref-wait').count(), 0);
  assert.equal(await page.getByText('웨이팅').count(), 0);
  assert.equal(await page.getByRole('heading', { name: /좋아하는/ }).count(), 1);
  assert.deepEqual(await page.locator('#pref-walk option').allInnerTexts(), ['5분까지', '10분까지', '15분까지', '20분까지', '30분까지']);
  assert.match(await page.locator('.screen').innerText(), /이보다 먼 길은 차로 갑니다/);
  assert.ok(await noOverflow(page), '취향 화면이 390px에서 가로로 넘친다');
  await page.getByRole('button', { name: '저장하고 다음' }).click();

  // 2. 여행 조건: 남의 여행이 들어 있지 않다.
  await heading(page, H_TRIP);
  assert.equal(await hashOf(page), '#trip');
  assert.equal(await page.locator('#trip-count').inputValue(), '2');
  assert.equal(await page.locator('#trip-arrive').inputValue(), '');
  assert.equal(await page.locator('#trip-leave').inputValue(), '');
  assert.equal(await page.locator('#trip-budget').inputValue(), '');
  assert.equal(await page.getByRole('group', { name: '어르신이 함께 가나요' }).getByRole('button', { name: '아니요' }).getAttribute('aria-pressed'), 'true');
  const start = await page.locator('#trip-start').inputValue();
  assert.equal(new Date(`${start}T00:00:00Z`).getUTCDay(), 6, '가는 날이 토요일이 아니다');
  assert.ok(await noOverflow(page), '여행 조건 화면이 390px에서 가로로 넘친다');
  await page.screenshot({ path: path.join(SHOTS, 'blank-start-390.png') });

  // 인원: 지우고 치면 친 숫자가 된다. 칸을 떠날 때 범위를 맞춘다.
  const count = page.locator('#trip-count');
  await count.click();
  await count.press('End');
  await count.press('Backspace');
  assert.equal(await count.inputValue(), '');
  await count.pressSequentially('3');
  assert.equal(await count.inputValue(), '3');
  await count.blur();
  assert.equal(await count.inputValue(), '3');
  await count.fill('99');
  await count.blur();
  assert.equal(await count.inputValue(), '30');
  await count.fill('');
  await count.blur();
  assert.equal(await count.inputValue(), '30', '빈칸으로 두면 앞의 값으로 돌아가야 한다');
  await count.fill('3');

  // 예산: 원으로 잘못 넣으면 알려 준다. 맞게 넣으면 원으로 되읽어 준다.
  await page.locator('#trip-budget').fill('150000');
  assert.match(await page.locator('.problems').innerText(), /단위는 만 원/);
  assert.ok(await page.getByRole('button', { name: '다음', exact: true }).isDisabled());
  await page.locator('#trip-budget').fill('10');
  assert.equal(await page.getByTestId('budget-echo').innerText(), '한 사람 100,000원');
  await page.locator('#trip-budget').fill('');

  // 날짜 순서가 틀리면 화면의 말로 알려 준다.
  await page.locator('#trip-end').fill('2020-01-01');
  assert.match(await page.locator('.problems').innerText(), /오는 날이 가는 날보다 빠릅니다/);
  const end = new Date(new Date(`${start}T00:00:00Z`).getTime() + 86400000).toISOString().slice(0, 10);
  await page.locator('#trip-end').fill(end);
  await page.getByRole('button', { name: '다음', exact: true }).click();

  // 3. 꼭 갈 곳: 고른 곳이 없다. 목록은 접혀 있고 단추는 바로 보인다.
  await heading(page, H_PICKS);
  assert.equal(await hashOf(page), '#picks');
  assert.equal(await page.getByTestId('picked').count(), 0);
  assert.ok((await page.getByTestId('group').count()) >= 3);
  assert.equal(await page.locator('.placebtn:visible').count(), 0, '장소 목록이 처음부터 펴져 있다');
  const make = page.getByRole('button', { name: '일정 만들기' });
  const box = await make.boundingBox();
  assert.ok(box && box.y + box.height <= 844, '일정 만들기가 첫 화면에 보이지 않는다');
  const tall = await page.evaluate(() => document.documentElement.scrollHeight);
  assert.ok(tall < 1500, `꼭 갈 곳 화면이 너무 길다: ${tall}px`);

  // 평소와 다르게 할 것은 한 줄로 접혀 있다.
  const overrides = page.getByTestId('overrides');
  assert.equal(await overrides.evaluate((el) => el.open), false);
  assert.equal(await page.getByTestId('override-maxWalkMin').isVisible(), false);
  assert.equal(await page.getByTestId('override-maxWaitMin').count(), 0);

  // 찾기: 종류를 가리키는 말과 꼬리표로 찾는다. 없으면 무엇으로 찾는지 알려 준다.
  const kinds = (c) => PLACES.filter((p) => p.category === c).length;
  await page.locator('#place-search').fill('카페');
  assert.equal(await page.locator('[data-category="cafe"] .placebtn:visible').count(), kinds('cafe'));
  await page.locator('#place-search').fill('맛집');
  assert.equal(await page.locator('[data-category="meal"] .placebtn:visible').count(), kinds('meal'));
  await page.locator('#place-search').fill('야경');
  assert.ok((await page.locator('.placebtn:visible').count()) > 0);
  await page.locator('#place-search').fill('반려견');
  assert.match(await page.getByTestId('search-empty').innerText(), /이름, 종류\(볼거리·식당·카페·체험\)/);
  await page.locator('#place-search').fill('숙소');
  assert.match(await page.getByTestId('search-stay').innerText(), /숙소 탭/);
  await page.locator('#place-search').fill('');
  assert.ok(await noOverflow(page), '꼭 갈 곳 화면이 390px에서 가로로 넘친다');
  await make.click();

  // 4. 일정표: 제목은 넣은 값으로 짓는다. 넣은 조건이 머리글에 보인다.
  await page.getByRole('tab', { name: '일정' }).waitFor();
  assert.equal(await hashOf(page), '#plan');
  assert.equal(await page.locator('.planhead h1').innerText(), '경주 1박 2일');
  assert.doesNotMatch(await page.locator('.planhead').innerText(), /가족 여행/);
  const conds = await page.getByTestId('conditions').innerText();
  for (const want of [/걷는 한도\s*10분까지/, /차\s*가져감/, /어르신\s*없음/, /도착\s*정하지 않음/, /출발\s*정하지 않음/, /예산\s*없음/, /꼭 갈 곳\s*없음/]) {
    assert.match(conds, want);
  }
  assert.match(await page.locator('.planhead').innerText(), /3명/);
  assert.ok((await page.getByTestId('item').count()) > 0, '빈 조건으로 만든 일정에 아무것도 없다');
  assert.ok(await noOverflow(page), '일정표가 390px에서 가로로 넘친다');

  // 뒤로 가기는 앞 화면으로 간다. 앱 밖으로 나가지 않는다.
  await page.goBack();
  await heading(page, H_PICKS);
  await page.goBack();
  await heading(page, H_TRIP);
  assert.equal(await page.locator('#trip-count').inputValue(), '3');
  await page.goBack();
  await heading(page, H_PREFS);
  await page.goForward();
  await page.goForward();
  await page.goForward();
  await page.getByRole('tab', { name: '일정' }).waitFor();
  assert.equal(await hashOf(page), '#plan');

  // 새로 고쳐도 일정이 남는다.
  await page.reload();
  await page.getByRole('tab', { name: '일정' }).waitFor();
  assert.equal(await page.locator('.planhead h1').innerText(), '경주 1박 2일');

  assert.deepEqual(seen.outside, [], '밖으로 나간 요청이 있다');
  assert.deepEqual(seen.errors, [], '브라우저 오류가 있다');
  await context.close();
});

test('예시 불러오기: 경주 가족 여행, 대안 바꾸기, 새로 고침, 날짜 바꾸기', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ko-KR' });
  const page = await context.newPage();
  const seen = watch(page);
  await page.goto(URL);
  await heading(page, H_PREFS);
  await page.getByRole('button', { name: '저장하고 다음' }).click();
  await heading(page, H_TRIP);

  // 예시를 불러오면 가족 여행의 조건이 들어온다.
  await page.getByRole('button', { name: '예시 불러오기' }).click();
  assert.equal(await page.locator('#trip-start').inputValue(), '2026-12-05');
  assert.equal(await page.locator('#trip-end').inputValue(), '2026-12-06');
  assert.equal(await page.locator('#trip-count').inputValue(), '5');
  assert.equal(await page.locator('#trip-arrive').inputValue(), '16:30');
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await heading(page, H_PICKS);
  const picked = page.getByTestId('picked');
  assert.equal(await picked.count(), EXAMPLE_PICKS);
  const galbiPick = picked.filter({ hasText: '영양숯불갈비' });
  assert.equal(await galbiPick.count(), 1);
  assert.equal(await page.locator(`[id="fix-${GALBI}-start"]`).inputValue(), '18:00');

  // 이번만 다른 것: 펴서 켜면 표시가 붙는다.
  await page.getByTestId('overrides').locator('summary').click();
  const walk = page.getByTestId('override-maxWalkMin');
  assert.equal(await walk.getByText('이번만', { exact: true }).count(), 0);
  await walk.getByRole('checkbox').check();
  await walk.locator('select').selectOption('15');
  assert.equal(await walk.getByText('이번만', { exact: true }).count(), 1);
  assert.match(await walk.innerText(), /15분까지/);
  await walk.getByRole('checkbox').uncheck();
  assert.ok(await noOverflow(page), '꼭 갈 곳 화면이 390px에서 가로로 넘친다');
  await page.getByRole('button', { name: '일정 만들기' }).click();

  // 일정표: 저녁은 12월 5일 18:00에 있고 시간이 고정이다.
  await page.getByRole('tab', { name: '일정' }).waitFor();
  assert.equal(await page.locator('.planhead h1').innerText(), '경주 가족 여행');
  assert.match(await page.locator('.planhead').innerText(), /5명 · 어르신 동행/);
  const conds = await page.getByTestId('conditions').innerText();
  for (const want of [/걷는 한도\s*10분까지/, /어르신\s*함께 감/, /도착\s*16:30/, new RegExp(`꼭 갈 곳\\s*${EXAMPLE_PICKS}곳`)]) assert.match(conds, want);
  const day1 = page.locator('[data-testid="day"][data-date="2026-12-05"]');
  assert.match(await day1.locator('.dayhead').innerText(), /12월 5일\(토\)/);
  const dinner = day1.locator(`[data-testid="item"][data-place="${GALBI}"]`);
  assert.equal(await dinner.count(), 1, '영양숯불갈비가 12월 5일에 없다');
  assert.match(await dinner.locator('time').innerText(), /^18:00/);
  assert.match(await dinner.innerText(), /시간 고정/);
  assert.equal(await dinner.getByTestId('alt-toggle').count(), 0, '시간을 정한 곳에 대안 버튼이 있다');
  assert.match(await day1.locator('.sumbox').innerText(), /12월 5일/);

  // 확인됨이 붙은 곳은 데이터에서도 verified여야 한다.
  const verifiedIds = new Set(PLACES.filter((p) => p.verification.status === 'verified').map((p) => p.id));
  const shown = await page
    .locator('[data-testid="item"]')
    .evaluateAll((els) =>
      els.filter((e) => [...e.querySelectorAll('.tag')].some((t) => t.textContent.trim() === '확인됨')).map((e) => e.getAttribute('data-place')),
    );
  for (const id of shown) assert.ok(verifiedIds.has(id), `${id}: 확인되지 않은 곳에 확인됨이 붙었다`);

  assert.ok(await noOverflow(page), '일정표가 390px에서 가로로 넘친다');
  await page.screenshot({ path: path.join(SHOTS, 'itinerary-header-390.png') });
  await page.screenshot({ path: path.join(SHOTS, 'itinerary-390.png'), fullPage: true });

  // 대안: 합계가 달라지는 대안을 찾아 바꾼다.
  const toggles = page.getByTestId('alt-toggle');
  const toggleCount = await toggles.count();
  assert.ok(toggleCount > 0, '대안이 있는 항목이 하나도 없다');
  let chosen = null;
  for (let i = 0; i < toggleCount && !chosen; i += 1) {
    await toggles.nth(i).click();
    const alts = page.getByTestId('alt');
    for (let j = 0; j < (await alts.count()); j += 1) {
      const delta = await alts.nth(j).getByTestId('alt-delta').innerText();
      if (/[+-]/.test(delta)) {
        chosen = { alt: alts.nth(j), toggle: toggles.nth(i), delta };
        break;
      }
    }
  }
  assert.ok(chosen, '이동이나 경비가 달라지는 대안이 없다');
  assert.equal(await chosen.toggle.getAttribute('aria-expanded'), 'true');
  assert.ok((await chosen.alt.locator('p').innerText()).length > 0, '대안에 이유가 없다');
  await chosen.toggle.scrollIntoViewIfNeeded();
  assert.ok(await noOverflow(page), '대안을 편 화면이 390px에서 가로로 넘친다');
  await page.screenshot({ path: path.join(SHOTS, 'alternatives-390.png') });

  const beforeSwap = await totals(page);
  const altName = await chosen.alt.locator('b').innerText();
  const altPlace = await chosen.alt.getAttribute('data-place');
  await chosen.alt.getByRole('button', { name: /바꾸기/ }).click();
  const swapped = page.locator(`[data-testid="item"][data-place="${altPlace}"]`);
  await swapped.waitFor();
  const afterSwap = await totals(page);
  assert.notDeepEqual(afterSwap, beforeSwap, `바꿨는데 합계가 그대로다 (${chosen.delta})`);
  assert.match(await page.getByTestId('notice').innerText(), new RegExp(altName));
  assert.equal((await dinner.locator('time').innerText()).slice(0, 5), '18:00');

  // 새로 고쳐도 일정과 바꾼 대안이 남는다.
  await page.reload();
  await page.getByRole('tab', { name: '일정' }).waitFor();
  assert.equal(await hashOf(page), '#plan');
  assert.equal(await swapped.count(), 1, '새로 고치니 바꾼 대안이 사라졌다');
  assert.deepEqual(await totals(page), afterSwap);
  assert.equal((await dinner.locator('time').innerText()).slice(0, 5), '18:00');

  // 조건 화면에 다녀와도 바꾼 대안이 남는다.
  await page.getByRole('button', { name: '조건 고치기' }).click();
  await heading(page, H_TRIP);
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await page.getByRole('button', { name: '일정 만들기' }).click();
  await page.getByRole('tab', { name: '일정' }).waitFor();
  assert.equal(await swapped.count(), 1, '조건 화면에 다녀오니 바꾼 대안이 사라졌다');
  assert.deepEqual(await totals(page), afterSwap);

  // 자세히: 주소, 확인 상태, 새 창으로 여는 출처.
  await dinner.getByRole('button', { name: /영양숯불갈비 자세히 보기/ }).click();
  const sheet = page.getByRole('dialog');
  await sheet.waitFor();
  assert.match(await sheet.innerText(), /경상북도 경주시 봉황로 79/);
  assert.match(await sheet.innerText(), /확인됨|일부 확인|확인 전/);
  const link = sheet.locator('.sources a').first();
  assert.equal(await link.getAttribute('target'), '_blank');
  assert.match(await link.getAttribute('rel'), /noopener/);
  assert.ok(await noOverflow(page), '자세히 화면이 390px에서 가로로 넘친다');
  await sheet.getByRole('button', { name: '닫기' }).click();
  assert.equal(await page.getByRole('dialog').count(), 0);

  // 숙소: 고르면 일정을 다시 짠다.
  await page.getByRole('tab', { name: '숙소' }).click();
  const stays = page.getByTestId('stay');
  assert.equal(await stays.count(), PLACES.filter((p) => p.category === 'stay').length);
  assert.ok(await noOverflow(page), '숙소 탭이 390px에서 가로로 넘친다');
  const hanok = page.locator('[data-testid="stay"][data-place="gj-hwangnamgwan"]');
  await hanok.getByRole('button', { name: '이 숙소로' }).click();
  await page.locator('.planhead', { hasText: '숙소 · 황남관 한옥마을' }).waitFor();
  assert.equal(await hanok.getByRole('button', { name: /선택됨/ }).getAttribute('aria-pressed'), 'true');
  assert.match(await page.getByTestId('notice').innerText(), /일정을 다시 짰습니다/);
  await page.getByRole('tab', { name: '일정' }).click();
  assert.ok((await page.locator('[data-testid="item"][data-place="gj-hwangnamgwan"]').count()) >= 1);
  assert.equal((await page.locator(`[data-date="2026-12-05"] [data-place="${GALBI}"] time`).innerText()).slice(0, 5), '18:00');

  // 경비: 종류별 합계, 모르는 값. 숙소는 모르는 값에 한 번만 나온다.
  await page.getByRole('tab', { name: '경비' }).click();
  assert.equal(await page.getByTestId('cost-total').innerText(), (await totals(page)).cost);
  assert.ok((await page.getByTestId('cost-row').count()) > 0);
  assert.match(await page.getByTestId('budget-line').innerText(), /예산을 넣지 않아/);
  const unknownText = (await page.getByTestId('cost-row-unknown').allInnerTexts()).join(' ');
  assert.ok(unknownText.split('황남관 한옥마을').length - 1 <= 1, '숙소가 모르는 값에 두 번 나온다');
  const unknownShown = await page.getByTestId('cost-unknown').count();
  assert.ok(await noOverflow(page), '경비 탭이 390px에서 가로로 넘친다');

  // 날짜를 바꿔도 막히지 않는다. 정해 둔 날짜만 풀리고 그렇다고 알려 준다.
  await page.getByRole('button', { name: '조건 고치기' }).click();
  await heading(page, H_TRIP);
  await page.locator('#trip-end').fill('2026-12-13');
  await page.locator('#trip-start').fill('2026-12-12');
  assert.match(await page.getByTestId('unfixed').innerText(), /영양숯불갈비/);
  await page.locator('#trip-budget').fill('10');
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await heading(page, H_PICKS);
  assert.equal(await page.getByTestId('picked').count(), EXAMPLE_PICKS);
  const galbiAgain = page.getByTestId('picked').filter({ hasText: '영양숯불갈비' });
  assert.equal(await galbiAgain.count(), 1);
  assert.equal(await galbiAgain.getByRole('checkbox').isChecked(), false);
  assert.match(await page.getByTestId('unfixed').innerText(), /영양숯불갈비/);
  assert.equal(await page.locator('.problems').count(), 0);
  const makeAgain = page.getByRole('button', { name: '일정 만들기' });
  assert.equal(await makeAgain.isDisabled(), false, '날짜를 바꾸니 일정 만들기가 막혔다');
  await makeAgain.click();
  await page.getByRole('tab', { name: '일정' }).waitFor();
  assert.equal(await page.locator('[data-testid="day"][data-date="2026-12-12"]').count(), 1);
  const moved = page.locator(`[data-testid="item"][data-place="${GALBI}"]`);
  assert.equal(await moved.count(), 1, '날짜를 바꾸니 꼭 갈 곳이 빠졌다');
  assert.match(await moved.innerText(), /내가 고른 곳/);
  assert.doesNotMatch(await moved.innerText(), /시간 고정/);
  assert.match(await page.getByTestId('conditions').innerText(), /예산\s*1인 10만 원/);

  // 예산: 값을 모르는 곳이 있으면 남는 돈을 말하지 않는다.
  await page.getByRole('tab', { name: '경비' }).click();
  const budgetText = await page.getByTestId('budget-line').innerText();
  assert.match(budgetText, /100,000원/);
  if ((await page.getByTestId('cost-unknown').count()) > 0) {
    assert.doesNotMatch(budgetText, /남습니다/);
    assert.match(budgetText, /모르는 곳이 \d+곳|넘습니다/);
  }
  assert.ok(unknownShown >= 0);

  assert.deepEqual(seen.outside, [], '밖으로 나간 요청이 있다');
  assert.deepEqual(seen.errors, [], '브라우저 오류가 있다');
  await context.close();
});

// 결정 D12: 꼭 갈 곳이 그날 쉬면 묻는다. 경주 동궁원은 월요일에 쉰다. 2026-12-07은 월요일이다.
const DONGGUNGWON = 'gj-donggungwon';
const MONDAY_TRIP = {
  draft: {
    title: null,
    city: '경주',
    startDate: '2026-12-07',
    endDate: '2026-12-08',
    count: 2,
    withElder: false,
    budgetPerPerson: null,
    arriveAt: '',
    leaveBy: '',
    stayId: null,
    picks: [{ placeId: DONGGUNGWON, fixed: null }],
    overrides: {},
  },
  swaps: [],
  planned: true,
  spaceId: '6f1f5c1e-8a51-4c43-9d3c-2b6f7d0c4a11',
  placeOverrides: {},
};

/** 월요일에 쉬는 곳을 고른 여행을 저장해 두고 일정표를 연다 */
async function openMondayTrip(width) {
  const context = await browser.newContext({ viewport: { width, height: 800 }, locale: 'ko-KR' });
  const page = await context.newPage();
  const seen = watch(page);
  await page.goto(URL);
  await page.evaluate((trip) => {
    localStorage.setItem('needed.prefs.v1', JSON.stringify({ maxWalkMin: 10, maxWaitMin: null, hasCar: true, likes: [], mood: [] }));
    localStorage.setItem('needed.session.v2', JSON.stringify(trip));
  }, MONDAY_TRIP);
  await page.goto(`${URL}#plan`);
  await page.reload();
  await page.getByRole('tab', { name: '일정' }).waitFor();
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('needed.session.v2')));
  const dayHas = (date) => page.locator(`[data-testid="day"][data-date="${date}"] [data-testid="item"][data-place="${DONGGUNGWON}"]`).count();
  return { context, page, seen, stored, dayHas };
}

test('쉬는 날인 꼭 갈 곳: 묻는 칸이 뜨고 세 선택이 맞게 동작한다 (360px)', async () => {
  // 묻기 전에는 옮기지 않는다.
  let t = await openMondayTrip(360);
  const ask = t.page.getByTestId('ask');
  assert.equal(await ask.count(), 1);
  assert.equal(await ask.locator('.ask-q').innerText(), '경주 동궁원은 12월 7일(월)에 쉽니다. 어떻게 할까요?');
  assert.equal(await t.dayHas('2026-12-07'), 1);
  for (const name of ['12월 8일(화)로 옮기기', '그대로 두기', '빼기']) {
    assert.equal(await ask.getByRole('button', { name, exact: true }).count(), 1, name);
  }
  assert.ok(await noOverflow(t.page), '묻는 칸이 360px에서 가로로 넘친다');
  const small = await ask.locator('button').evaluateAll((els) =>
    els.map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0 && r.height < 44).length,
  );
  assert.equal(small, 0, '묻는 칸의 단추가 44px보다 작다');
  await ask.scrollIntoViewIfNeeded();
  await t.page.screenshot({ path: path.join(SHOTS, 'conflict-ask-360.png') });

  // 다른 날로 옮기기: 고른 날로 옮겨 다시 짜고, 새로 고침해도 그대로다.
  await ask.getByRole('button', { name: '12월 8일(화)로 옮기기' }).click();
  assert.equal(await t.page.getByTestId('ask').count(), 0);
  assert.equal(await t.page.getByTestId('notice').innerText(), '경주 동궁원을 12월 8일(화)로 옮겨 일정을 다시 짰습니다.');
  assert.equal(await t.dayHas('2026-12-08'), 1);
  assert.equal(await t.dayHas('2026-12-07'), 0);
  assert.deepEqual((await t.stored()).pins, [{ placeId: DONGGUNGWON, date: '2026-12-08' }]);
  await t.page.reload();
  await t.page.getByRole('tab', { name: '일정' }).waitFor();
  assert.equal(await t.page.getByTestId('ask').count(), 0);
  assert.equal(await t.dayHas('2026-12-08'), 1);
  assert.deepEqual(t.seen.errors, []);
  await t.context.close();

  // 그대로 두기: 그날에 두고 경고만 남긴다.
  t = await openMondayTrip(360);
  await t.page.getByTestId('ask').getByRole('button', { name: '그대로 두기' }).click();
  assert.equal(await t.page.getByTestId('ask').count(), 0);
  assert.equal(await t.dayHas('2026-12-07'), 1);
  assert.match(await t.page.getByTestId('warnings').innerText(), /경주 동궁원: 12월 7일\(월\)은 쉬는 날입니다/);
  assert.deepEqual((await t.stored()).pins, [{ placeId: DONGGUNGWON, date: '2026-12-07' }]);
  await t.context.close();

  // 빼기: 한 번 더 물은 뒤에만 뺀다. 취소하면 그대로다.
  t = await openMondayTrip(360);
  const card = t.page.getByTestId('ask');
  await card.getByRole('button', { name: '빼기', exact: true }).click();
  await card.getByRole('button', { name: '취소' }).click();
  assert.equal((await t.stored()).draft.picks.length, 1);
  await card.getByRole('button', { name: '빼기', exact: true }).click();
  await card.getByRole('button', { name: '뺍니다' }).click();
  assert.equal(await t.page.getByTestId('ask').count(), 0);
  assert.equal(await t.page.getByTestId('notice').innerText(), '경주 동궁원을 꼭 갈 곳에서 뺐습니다. 일정을 다시 짰습니다.');
  assert.deepEqual((await t.stored()).draft.picks, []);
  assert.deepEqual(t.seen.errors, []);
  await t.context.close();
});

test('1280px에서도 가로로 넘치지 않는다', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'ko-KR' });
  const page = await context.newPage();
  await page.goto(URL);
  assert.ok(await noOverflow(page), '취향 화면이 1280px에서 가로로 넘친다');
  await page.getByRole('button', { name: '저장하고 다음' }).click();
  await heading(page, H_TRIP);
  await page.getByRole('button', { name: '예시 불러오기' }).click();
  assert.ok(await noOverflow(page), '여행 조건 화면이 1280px에서 가로로 넘친다');
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await heading(page, H_PICKS);
  await page.getByTestId('overrides').locator('summary').click();
  for (const g of await page.getByTestId('group').all()) await g.locator('summary').click();
  assert.ok(await noOverflow(page), '꼭 갈 곳 화면이 1280px에서 가로로 넘친다');
  await page.getByRole('button', { name: '일정 만들기' }).click();
  await page.getByRole('tab', { name: '일정' }).waitFor();
  assert.ok(await noOverflow(page), '일정 탭이 1280px에서 가로로 넘친다');
  await page.getByTestId('alt-toggle').first().click();
  assert.ok(await noOverflow(page), '대안을 편 화면이 1280px에서 가로로 넘친다');
  await page.getByRole('tab', { name: '숙소' }).click();
  assert.ok(await noOverflow(page), '숙소 탭이 1280px에서 가로로 넘친다');
  await page.getByRole('tab', { name: '경비' }).click();
  assert.ok(await noOverflow(page), '경비 탭이 1280px에서 가로로 넘친다');
  await context.close();
});

test('누르는 곳은 44px보다 작지 않다 (390px)', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ko-KR' });
  const page = await context.newPage();
  await page.goto(URL);
  const small = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('button, select, input:not([type="checkbox"]), summary, a[href]')]
        .map((el) => ({ el, r: el.getBoundingClientRect() }))
        .filter(({ r }) => r.width > 0 && r.height > 0 && (r.height < 44 || r.width < 44))
        .map(({ el, r }) => `${el.tagName} "${(el.textContent || el.id || '').trim().slice(0, 20)}" ${Math.round(r.width)}x${Math.round(r.height)}px`),
    );
  assert.deepEqual(await small(), []);
  await page.getByRole('button', { name: '저장하고 다음' }).click();
  await heading(page, H_TRIP);
  await page.getByRole('button', { name: '예시 불러오기' }).click();
  assert.deepEqual(await small(), []);
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await heading(page, H_PICKS);
  await page.getByTestId('overrides').locator('summary').click();
  for (const key of ['maxWalkMin', 'hasCar', 'likes']) await page.getByTestId(`override-${key}`).getByRole('checkbox').check();
  for (const g of await page.getByTestId('group').all()) await g.locator('summary').click();
  assert.deepEqual(await small(), []);
  for (const key of ['maxWalkMin', 'hasCar', 'likes']) await page.getByTestId(`override-${key}`).getByRole('checkbox').uncheck();
  await page.getByRole('button', { name: '일정 만들기' }).click();
  await page.getByRole('tab', { name: '일정' }).waitFor();
  await page.getByTestId('alt-toggle').first().click();
  assert.deepEqual(await small(), []);
  await page.getByRole('tab', { name: '숙소' }).click();
  assert.deepEqual(await small(), []);
  await context.close();
});
