// 초대 암호를 이 브라우저에 기억한다(05의 5절 "암호"). 저장이 막혀도 앱은 돈다.

const KEY = 'needed.invite.v1';

/** 저장이 막힌 브라우저에서도 이번 방문 동안은 다시 묻지 않게 메모리에도 둔다 */
let memory: string | null = null;

/** localStorage와 같은 모양. 시험에서 바꿔 끼운다 */
export interface InviteStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** 브라우저의 localStorage. 없거나 막혔으면 null */
function browserStorage(): InviteStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** 기억한 암호. 없거나 읽을 수 없으면 null */
export function loadInvite(storage: InviteStorage | null = browserStorage()): string | null {
  try {
    const v = storage?.getItem(KEY)?.trim();
    if (v) return v;
  } catch {
    // 읽지 못하면 메모리의 것을 쓴다
  }
  return memory;
}

export function saveInvite(invite: string, storage: InviteStorage | null = browserStorage()): void {
  memory = invite.trim() || null;
  try {
    storage?.setItem(KEY, invite.trim());
  } catch {
    // 저장이 막혀도 이번 방문에는 쓸 수 있다
  }
}

export function clearInvite(storage: InviteStorage | null = browserStorage()): void {
  memory = null;
  try {
    storage?.removeItem(KEY);
  } catch {
    // 지우지 못해도 다음 요청에서 다시 묻는다
  }
}
