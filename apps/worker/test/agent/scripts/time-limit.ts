// ④ 시간 초과: 차례마다 페이지를 여는데 시계가 빨리 간다. 보고하기 전에 시간이 다 된다.
import { TOUR, navigate, report, turn } from './helpers';

export function timeLimitScript() {
  return [
    turn([navigate(`${TOUR}/`)]),
    turn([navigate(`${TOUR}/place/daereungwon`)]),
    turn([navigate(`${TOUR}/place/cheomseongdae`)]),
    turn([report([])]),
  ];
}
