// screenshot 도구(05의 4-7절). 비밀 칸을 덮은 JPEG 하나와 글 하나를 준다. 사진은 파일로 남기지 않는다.
import { SCREENSHOT_QUALITY, takeScreenshot } from '../page/screenshot';
import { errorOutcome, outcome } from '../actions/common';
import { defineTool, spaceArg, withSpace } from './common';

export const screenshotTool = defineTool({
  name: 'screenshot',
  title: '화면 사진 / Screenshot',
  inputSchema: { space: spaceArg },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  async run(args, _ctx) {
    return withSpace(_ctx, args.space, async (space) => {
      try {
        const shot = await takeScreenshot(space);
        return {
          outcome: await outcome(space, 'ok', undefined, { data: { mimeType: 'image/jpeg', quality: SCREENSHOT_QUALITY, bytes: shot.image.length } }),
          extras: { image: { data: shot.image.toString('base64'), mimeType: 'image/jpeg' } },
        };
      } catch (error) {
        return { outcome: await errorOutcome(space, error) };
      }
    });
  },
});
