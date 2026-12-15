// 화면 사진 시험(06의 BT08 완료 확인 ⑥, 05의 4-7절, BC4).
// JPEG 손실을 생각해 덮개 자리 가운데 몇 점이 거의 검정인지 본다.
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Space } from '../../src/browser/space';
import { takeScreenshot } from '../../src/page/screenshot';
import { makeHarness, type Harness } from '../browser/helpers';

let h: Harness;
let space: Space;
let decoder: Page;

beforeAll(async () => {
  h = makeHarness();
  space = await h.manager.openSpace({});
  // 사진 풀기는 다른 공간의 빈 페이지에서 한다(바깥 접속 없음)
  decoder = (await h.manager.openSpace({})).page;
});
afterAll(async () => {
  await h.dispose();
});

/** 사진의 몇 점 색. 브라우저의 캔버스로 JPEG를 푼다 */
async function pixels(image: Buffer, points: { x: number; y: number }[]): Promise<[number, number, number][]> {
  // 이 패키지의 tsconfig에는 DOM 타입이 없어 글로 넘긴다
  const arg = JSON.stringify({ src: `data:image/jpeg;base64,${image.toString('base64')}`, points });
  return decoder.evaluate<[number, number, number][]>(`(async ({ src, points }) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    return points.map(({ x, y }) => {
      const d = ctx.getImageData(x, y, 1, 1).data;
      return [d[0], d[1], d[2]];
    });
  })(${arg})`);
}

/** 상자 안쪽 다섯 점 */
function insidePoints(box: { x: number; y: number; width: number; height: number }) {
  const cx = Math.round(box.x + box.width / 2);
  const cy = Math.round(box.y + box.height / 2);
  const dx = Math.max(1, Math.floor(box.width / 4));
  const dy = Math.max(1, Math.floor(box.height / 4));
  return [
    { x: cx, y: cy },
    { x: cx - dx, y: cy },
    { x: cx + dx, y: cy },
    { x: cx, y: cy - dy },
    { x: cx, y: cy + dy },
  ];
}

const nearBlack = ([r, g, b]: [number, number, number]) => r < 40 && g < 40 && b < 40;

describe('takeScreenshot', () => {
  it('⑥ 카드 칸 자리의 픽셀이 덮개 색이다', async () => {
    await space.page.goto('https://pay.example.test/');
    for (const name of ['card_number', 'card_exp', 'card_cvc']) await space.page.fill(`input[name=${name}]`, name === 'card_number' ? '4111 1111 1111 1111' : '1229');
    const shot = await takeScreenshot(space);
    expect(shot.url).toBe('https://pay.example.test/');
    expect(shot.image.subarray(0, 2).toString('hex')).toBe('ffd8'); // JPEG
    for (const name of ['card_number', 'card_exp', 'card_cvc']) {
      const box = await space.page.locator(`input[name=${name}]`).boundingBox();
      expect(box).not.toBeNull();
      const colors = await pixels(shot.image, insidePoints(box!));
      expect(colors.every(nearBlack), `${name}: ${JSON.stringify(colors)}`).toBe(true);
    }
    // 덮지 않은 바탕은 밝다
    const [background] = await pixels(shot.image, [{ x: 1200, y: 700 }]);
    expect(background!.every((c) => c > 200)).toBe(true);
  });

  it('비밀번호 칸도 덮는다. 보통 칸은 덮지 않는다', async () => {
    await space.page.goto('https://shop.example.test/login');
    await space.page.fill('input[name=username]', 'tester-id');
    await space.page.fill('input[name=password]', 'PW-7f3a9c');
    const shot = await takeScreenshot(space);
    const pw = await space.page.locator('input[name=password]').boundingBox();
    expect((await pixels(shot.image, insidePoints(pw!))).every(nearBlack)).toBe(true);
    const user = await space.page.locator('input[name=username]').boundingBox();
    const [left] = await pixels(shot.image, [{ x: Math.round(user!.x + user!.width - 4), y: Math.round(user!.y + user!.height / 2) }]);
    expect(nearBlack(left!)).toBe(false);
  });

  it('그림자 DOM 안의 비밀번호 칸도 덮는다', async () => {
    await space.page.setContent('<div id="host" style="background:#fff"></div><script>const r=document.getElementById("host").attachShadow({mode:"open"});r.innerHTML="<input type=password style=\\"width:200px;height:30px\\">";</script>');
    const shot = await takeScreenshot(space);
    const box = await space.page.locator('#host input').boundingBox();
    expect((await pixels(shot.image, insidePoints(box!))).every(nearBlack)).toBe(true);
  });

  it('라벨로만 알 수 있는 카드 칸도 덮는다', async () => {
    await space.page.setContent('<p><label>카드 번호 <input name="x1" style="width:240px;height:30px"></label></p>');
    await space.page.fill('input[name=x1]', '4111 1111 1111 1111');
    const shot = await takeScreenshot(space);
    const box = await space.page.locator('input[name=x1]').boundingBox();
    expect((await pixels(shot.image, insidePoints(box!))).every(nearBlack)).toBe(true);
  });

  it('페이지 글 속 인증번호와 카드 번호도 덮는다(검수 지적 6)', async () => {
    await space.page.goto('https://otp.example.test/');
    await space.page.evaluate(`document.body.insertAdjacentHTML('beforeend', '<p id="card" style="font-size:20px">결제 카드 4111 1111 1111 1111</p>')`);
    const shot = await takeScreenshot(space);
    for (const selector of ['p:has-text("482913")', '#card']) {
      const box = await space.page.locator(selector).boundingBox();
      const colors = await pixels(shot.image, insidePoints(box!));
      expect(colors.every(nearBlack), `${selector}: ${JSON.stringify(colors)}`).toBe(true);
    }
    // 숫자가 없는 글은 덮지 않는다
    const title = await space.page.locator('h1').boundingBox();
    const [right] = await pixels(shot.image, [{ x: Math.round(title!.x + title!.width - 2), y: Math.round(title!.y + 2) }]);
    expect(nearBlack(right!)).toBe(false);
  });

  it('네 칸으로 나눈 카드 번호 칸을 덮는다(검수 지적 6)', async () => {
    await space.page.setContent(
      '<form method="post" action="/pay">' + [1, 2, 3, 4].map((n) => `<input name="num${n}" maxlength="4" style="width:60px;height:30px">`).join('') + '</form>',
    );
    for (const n of [1, 2, 3, 4]) await space.page.fill(`input[name=num${n}]`, '4111');
    const shot = await takeScreenshot(space);
    for (const n of [1, 2, 3, 4]) {
      const box = await space.page.locator(`input[name=num${n}]`).boundingBox();
      expect((await pixels(shot.image, insidePoints(box!))).every(nearBlack), `num${n}`).toBe(true);
    }
  });

  it('창이 닫혔으면 window-closed', async () => {
    const other = await h.manager.openSpace({});
    await other.page.close();
    await expect(takeScreenshot(other)).rejects.toMatchObject({ reason: 'window-closed' });
  });
});
