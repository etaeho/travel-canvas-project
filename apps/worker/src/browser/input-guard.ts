// 입력 칸 검사(05의 4-3절 5단계). 검색창에만 입력한다.
// 칸 종류 판단은 @needed/browser-core의 classifyField로 옮겼다. 막는 정책은 워커에 둔다.
import { classifyField, isSearchField } from '@needed/browser-core';
import type { InputInfo } from './runner';

/** 워커가 막는 칸 종류: 비밀(비밀번호·카드·인증번호), 이메일, 전화, 파일 */
const BLOCKED_KINDS: readonly string[] = ['secret', 'email', 'tel', 'file'];

/** 비밀번호·이메일·전화·카드 칸인가. 숫자 칸(type=number)도 워커는 막는다(옮기기 전과 같게) */
export function isSecretInput(el: InputInfo): boolean {
  if (el.type === 'number') return true;
  return BLOCKED_KINDS.includes(classifyField(el));
}

/**
 * 검색창인가. input[type=search], role=searchbox, 또는
 * name·id·placeholder에 search·query·q·검색이 있는 input[type=text].
 * 비밀번호·이메일·전화·카드 칸은 늘 아니다.
 */
export function isSearchInput(el: InputInfo): boolean {
  return isSearchField(el);
}
