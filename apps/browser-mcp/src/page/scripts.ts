// 페이지를 읽는 서버 스크립트(05의 4-6절, 4-7절). AI의 자바스크립트 실행과 다르다.
// 요소 목록은 browser-core의 INSPECT_JS가 만든다. INSPECT_JS는 칸 값을 읽지 않는다.
// 칸 값은 READ_VALUES_JS가 읽는다. TS 쪽이 비밀 칸이 아니라고 판단한 요소 번호만 받는다.
// 이 패키지의 tsconfig에는 DOM 타입이 없어 글로 넘긴다.
import { randomBytes } from 'node:crypto';
import type { Frame, Page } from 'playwright';
import { INSPECT_JS, type ElementInfo, type InputInfo } from '@needed/browser-core';

/**
 * 한 번이라도 비밀번호 칸(type=password)이었던 칸을 기억하는 함수의 이름. 프로세스마다 새로 정한다.
 * 비밀번호 보기 버튼이 칸을 글 칸으로 바꿔도 비밀 칸으로 다룬다(검수 지적 4).
 * DOM에 표시를 심지 않으려고 페이지 전역에 열거되지 않는 함수 하나만 둔다.
 */
export const PASSWORD_PROBE = `_${randomBytes(8).toString('hex')}`;

/**
 * 사람이 창에서 직접 누르거나 쳤을 때 부르는 바인딩 이름. 프로세스마다 새로 정한다(검수 지적 5).
 * 미리 넣는 스크립트가 이 함수를 잡아 두고 전역에서 지운다. 페이지 스크립트는 부를 수 없고,
 * isTrusted 입력을 만들 수도 없어 사람 입력을 흉내 낼 수 없다.
 * (요청 검사 안에서 페이지에 묻는 방식은 이동 중에 답이 오지 않아 쓰지 않는다. 2026-12-15 확인)
 */
export const HUMAN_INPUT_BINDING = `_${randomBytes(8).toString('hex')}`;

/**
 * 문맥의 모든 페이지·틀에 미리 넣는 스크립트.
 * 1. 비밀번호 칸을 처음 볼 때 기억한다(PASSWORD_PROBE).
 * 2. 사람의 입력(isTrusted인 누르기·키)을 서버에 알린다(HUMAN_INPUT_BINDING).
 * 페이지 스크립트보다 먼저 돈다. 함수는 바꿀 수 없게 둔다.
 */
export const PAGE_MEMORY_JS = `(() => {
  const KEY = ${JSON.stringify(PASSWORD_PROBE)};
  if (Object.prototype.hasOwnProperty.call(window, KEY)) return;
  const seen = new WeakSet();
  const isPw = (v) => (v || '').toLowerCase() === 'password';
  const note = (el) => { if (el && el.tagName === 'INPUT' && isPw(el.getAttribute('type'))) seen.add(el); };
  const scan = (root) => {
    note(root);
    if (root.querySelectorAll) for (const el of root.querySelectorAll('input')) note(el);
  };
  new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'attributes') {
        if (isPw(r.oldValue)) seen.add(r.target);
        note(r.target);
      } else for (const n of r.addedNodes) if (n.nodeType === 1) scan(n);
    }
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['type'], attributeOldValue: true });
  document.addEventListener('DOMContentLoaded', () => scan(document));
  const fixed = (name, value) => Object.defineProperty(window, name, { value, enumerable: false, writable: false, configurable: false });
  fixed(KEY, (el) => seen.has(el) || (!!el && el.tagName === 'INPUT' && isPw(el.getAttribute('type'))));
  // 사람 입력 알리기. 바인딩을 잡아 두고 전역에서 지운다
  const report = window[${JSON.stringify(HUMAN_INPUT_BINDING)}];
  try { delete window[${JSON.stringify(HUMAN_INPUT_BINDING)}]; } catch {}
  let last = 0;
  const onInput = (e) => {
    if (!e.isTrusted || typeof report !== 'function') return;
    const t = Date.now();
    if (t - last < 200) return;
    last = t;
    try { report(); } catch {}
  };
  for (const type of ['pointerdown', 'mousedown', 'keydown', 'touchstart']) window.addEventListener(type, onInput, true);
})()`;

/**
 * INSPECT_JS와 같은 방식으로 보이는 요소 목록을 다시 만드는 앞부분.
 * 번호가 같은 요소인지는 칸 정보(InputInfo) 전부를 견줘 본다. 다르면 읽지 않는다.
 */
const LIST_PRELUDE = `
  const SEL = 'a[href],button,input,select,textarea,summary,label,[role=button],[role=link],[role=searchbox],[role=textbox],[onclick]';
  const attr = (el, n) => el.getAttribute(n);
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
  };
  const clean = (s) => (s || '').replace(/\\s+/g, ' ').trim().slice(0, 200);
  const labelOf = (el) => {
    const parts = [];
    if (el.labels) for (const l of el.labels) parts.push(l.innerText || l.textContent || '');
    const by = attr(el, 'aria-labelledby');
    if (by) for (const id of by.split(/\\s+/)) {
      const t = id && document.getElementById(id);
      if (t) parts.push(t.innerText || t.textContent || '');
    }
    const s = clean(parts.join(' '));
    return s || null;
  };
  const probe = arg && typeof arg.probe === 'string' ? window[arg.probe] : null;
  const wasPassword = (el) => typeof probe === 'function' && probe(el) === true;
  const inputInfo = (el) => ({
    tag: el.tagName.toLowerCase(),
    type: wasPassword(el) ? 'password' : (attr(el, 'type') || '').toLowerCase() || null,
    role: attr(el, 'role'),
    name: attr(el, 'name'),
    id: el.id || null,
    placeholder: attr(el, 'placeholder'),
    autocomplete: attr(el, 'autocomplete'),
    ariaLabel: attr(el, 'aria-label'),
    label: labelOf(el),
    maxLength: typeof el.maxLength === 'number' && el.maxLength > 0 ? el.maxLength : null,
  });
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const all = Array.from(document.querySelectorAll(SEL)).filter(visible);
`;

/**
 * 칸 값을 읽는다. 인자: { items: [{ index, info }] }. index는 INSPECT_JS 목록의 0부터 센 자리.
 * 그 자리의 요소가 info와 같고, 비밀번호·숨긴 칸·카드·인증번호 autocomplete가 아닐 때만 읽는다.
 * 돌려주는 것: [{ index, value }]. 체크 칸과 라디오는 'checked' 또는 'unchecked'.
 */
export const READ_VALUES_JS = `(arg) => {
  ${LIST_PRELUDE}
  const NEVER_TYPES = ['password', 'hidden', 'file'];
  const out = [];
  for (const item of arg.items) {
    const el = all[item.index];
    if (!el || !same(inputInfo(el), item.info)) continue;
    const tag = el.tagName;
    if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') continue;
    const type = (attr(el, 'type') || '').toLowerCase();
    if (tag === 'INPUT' && NEVER_TYPES.includes(type)) continue;
    if (wasPassword(el)) continue;
    if (/cc-|password|one-time-code/i.test(attr(el, 'autocomplete') || '')) continue;
    if (type === 'checkbox' || type === 'radio') {
      out.push({ index: item.index, value: el.checked ? 'checked' : 'unchecked' });
      continue;
    }
    out.push({ index: item.index, value: String(el.value == null ? '' : el.value).slice(0, 200) });
  }
  return out;
}`;

/**
 * 요소의 XPath. 사진에서 덮을 칸과 누를 요소의 locator를 만든다. 인자: { items: [{ index, info }] }.
 * 그 자리의 요소가 info와 다르면 null을 돌려준다(같은 요소를 못 찾았다).
 */
export const ELEMENT_PATHS_JS = `(arg) => {
  ${LIST_PRELUDE}
  const pathOf = (el) => {
    const steps = [];
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      let i = 1;
      for (let s = e.previousElementSibling; s; s = s.previousElementSibling) if (s.tagName === e.tagName) i++;
      steps.unshift(e.tagName.toLowerCase() + '[' + i + ']');
    }
    return '/' + steps.join('/');
  };
  const out = [];
  for (const item of arg.items) {
    const el = all[item.index];
    if (!el || !same(inputInfo(el), item.info)) return null;
    out.push(pathOf(el));
  }
  return out;
}`;

/** INSPECT_JS가 주는 요소. 0부터 센 목록 자리를 붙인다 */
export interface InspectedElement extends ElementInfo {
  index: number;
}

/** 칸 정보만 뗀다. READ_VALUES_JS와 ELEMENT_PATHS_JS가 같은 요소인지 견주는 데 쓴다 */
export function inputInfoOf(el: ElementInfo): InputInfo {
  return {
    tag: el.tag,
    type: el.type,
    role: el.role,
    name: el.name,
    id: el.id,
    placeholder: el.placeholder,
    autocomplete: el.autocomplete,
    ariaLabel: el.ariaLabel,
    label: el.label ?? null,
    maxLength: el.maxLength ?? null,
  };
}

type Target = Page | Frame;

/** 좌표의 요소, 초점이 있는 요소 */
export async function inspectOne(target: Target, arg: { mode: 'point'; x: number; y: number } | { mode: 'focused' }): Promise<ElementInfo | null> {
  return target.evaluate<ElementInfo | null>(`(${INSPECT_JS})(${JSON.stringify({ ...arg, probe: PASSWORD_PROBE })})`);
}

/** 보이는 요소 목록 */
export async function inspectList(target: Target): Promise<InspectedElement[]> {
  const list = await target.evaluate<ElementInfo[]>(`(${INSPECT_JS})(${JSON.stringify({ mode: 'list', probe: PASSWORD_PROBE })})`);
  return list.map((el, index) => ({ ...el, index }));
}

/** 비밀 칸이 아닌 칸의 값. 목록 자리 → 값 */
export async function readValues(target: Target, elements: readonly InspectedElement[]): Promise<Map<number, string>> {
  if (elements.length === 0) return new Map();
  const items = elements.map((el) => ({ index: el.index, info: inputInfoOf(el) }));
  const values = await target.evaluate<{ index: number; value: string }[]>(`(${READ_VALUES_JS})(${JSON.stringify({ items, probe: PASSWORD_PROBE })})`);
  return new Map(values.map((v) => [v.index, v.value]));
}

/** 요소의 XPath. 같은 요소를 못 찾으면 null */
export async function elementPaths(target: Target, elements: readonly InspectedElement[]): Promise<string[] | null> {
  if (elements.length === 0) return [];
  const items = elements.map((el) => ({ index: el.index, info: inputInfoOf(el) }));
  return target.evaluate<string[] | null>(`(${ELEMENT_PATHS_JS})(${JSON.stringify({ items, probe: PASSWORD_PROBE })})`);
}

/**
 * 끊긴 이동 뒤에는 브라우저가 오류 화면으로 바뀌는 중일 수 있다.
 * 그때는 바뀔 때까지 기다렸다가 다시 읽는다.
 */
export async function settled<T>(page: Page, read: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await read();
    } catch (error) {
      if (attempt >= 4 || page.isClosed()) throw error;
      await page.waitForLoadState('load').catch(() => {});
      await new Promise((r) => setTimeout(r, 50));
    }
  }
}

