// ⑦ 취소: 첫 페이지를 연 뒤 사용자가 멈춘다. 대본에는 뒤 차례가 남아 있다.
import { TOUR, navigate, readText, report, turn } from './helpers';

export function cancelScript() {
  return [turn([navigate(`${TOUR}/place/daereungwon`), readText()]), turn([readText()]), turn([report([])])];
}
