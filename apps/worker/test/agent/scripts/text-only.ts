// ⑥ 도구 없이 글만 두 번 답한다.
import { turn } from './helpers';

export function textOnlyScript() {
  return [
    turn([{ type: 'text', text: '대릉원은 경주에 있습니다.' }], 'end_turn'),
    turn([{ type: 'text', text: '더 알려 드릴 것이 없습니다.' }], 'end_turn'),
  ];
}
