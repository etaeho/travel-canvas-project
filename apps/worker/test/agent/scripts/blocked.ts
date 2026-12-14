// ② 차단 → 다른 출처: 보안 문자 사이트에서 막히고 공식 안내로 넘어가 보고한다.
import { TOUR, navigate, readText, report, turn } from './helpers';

export const CAPTCHA = 'https://captcha.example.test/';
export const PAGE = `${TOUR}/place/cheomseongdae`;

export function blockedScript() {
  return [
    turn([navigate(CAPTCHA), readText()]),
    turn([navigate(PAGE)]),
    turn([report([], ['주차'])]),
  ];
}
