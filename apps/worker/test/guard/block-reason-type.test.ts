import { describe, expectTypeOf, it } from 'vitest';

// 공유 패키지의 BlockReason은 니디드 패키지에 기대지 않으려고 새로 두었다(웹 제어 MCP 05의 7절 Y4).
// 두 타입이 어긋나지 않는지 본다. 판단은 typecheck가 한다.
describe('BlockReason', () => {
  it('@needed/browser-core와 @needed/lookup의 타입이 같다', () => {
    expectTypeOf<import('@needed/browser-core').BlockReason>().toEqualTypeOf<import('@needed/lookup').BlockReason>();
  });
});
