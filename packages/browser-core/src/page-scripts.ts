// 페이지를 읽는 두 스크립트. 워커의 playwright-runner.ts에서 글 그대로 옮겼다.
// 아래 두 스크립트는 서버 코드가 페이지를 읽는 데 쓴다. AI의 자바스크립트 실행과 다르다.
// 이 패키지의 tsconfig에는 DOM 타입이 없어 글로 넘긴다.

/**
 * 보이는 글. innerText에서 흰 바탕의 흰 글씨처럼 배경과 같은 색 글, 투명한 글,
 * 아주 작은 글을 뺀다. display:none은 innerText가 이미 뺀다.
 * 그 밖에 aria-hidden, 화면 밖(왼쪽·위쪽, 페이지 폭 너머), clip·clip-path로 잘린 글,
 * 크기가 없고 넘침을 숨긴 상자 안의 글도 뺀다. 스크롤하면 보이는 아래쪽 글은 남긴다.
 */
export const VISIBLE_TEXT_JS = `(() => {
  const body = document.body;
  if (!body) return '';
  let text = body.innerText;
  const parse = (c) => {
    const m = /rgba?\\(([^)]+)\\)/.exec(c || '');
    if (!m) return null;
    const p = m[1].split(',').map((s) => parseFloat(s));
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  };
  const backgroundOf = (el) => {
    for (let e = el; e; e = e.parentElement) {
      const c = parse(getComputedStyle(e).backgroundColor);
      if (c && c.a > 0) return c;
    }
    return { r: 255, g: 255, b: 255, a: 1 };
  };
  const near = (a, b) => Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b) < 30;
  const pageWidth = Math.max(document.documentElement.scrollWidth, window.innerWidth);
  const offscreen = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return false;
    return r.right + window.scrollX <= 0 || r.bottom + window.scrollY <= 0 || r.left + window.scrollX >= pageWidth;
  };
  const clipped = (s) => {
    const cp = s.clipPath || '';
    if (/inset\\(\\s*(50|100)%|circle\\(\\s*0(px|%)?\\s*[a)]|ellipse\\(\\s*0(px|%)?\\s|polygon\\(\\s*(0(px|%)?\\s+0(px|%)?\\s*,?\\s*)+\\)/.test(cp)) return true;
    if (s.position === 'absolute' || s.position === 'fixed') {
      const m = /rect\\(([^)]*)\\)/.exec(s.clip || '');
      if (m) {
        const v = m[1].split(/[\\s,]+/).filter(Boolean).map((x) => parseFloat(x));
        if (v.length === 4 && v.every((x) => !isNaN(x)) && (v[2] - v[0] <= 1 || v[1] - v[3] <= 1)) return true;
      }
    }
    return false;
  };
  const tinyBox = (el, s) => {
    const over = [s.overflow, s.overflowX, s.overflowY].some((o) => o === 'hidden' || o === 'clip');
    if (!over) return false;
    const r = el.getBoundingClientRect();
    return r.width <= 1 || r.height <= 1;
  };
  const hiddenByAncestor = (el) => {
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      if ((e.getAttribute('aria-hidden') || '').toLowerCase() === 'true') return true;
      const s = getComputedStyle(e);
      if (clipped(s) || tinyBox(e, s)) return true;
    }
    return false;
  };
  for (const el of body.querySelectorAll('*')) {
    const own = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim() !== '');
    if (!own) continue;
    const s = getComputedStyle(el);
    const fg = parse(s.color);
    const hidden =
      (fg && (fg.a === 0 || near(fg, backgroundOf(el)))) ||
      parseFloat(s.opacity) === 0 ||
      parseFloat(s.fontSize) < 2 ||
      offscreen(el) ||
      hiddenByAncestor(el);
    if (!hidden) continue;
    const t = (el.innerText || '').trim();
    if (t) text = text.replace(t, '');
  }
  return text;
})()`;

/** 누를 수 있는 요소 목록, 좌표의 요소, 초점이 있는 요소 */
export const INSPECT_JS = `(arg) => {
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
    if (by) for (const id of by.split(/\s+/)) {
      const t = id && document.getElementById(id);
      if (t) parts.push(t.innerText || t.textContent || '');
    }
    const s = clean(parts.join(' '));
    return s || null;
  };
  // arg.probe: 한 번이라도 비밀번호 칸이었던 칸을 기억하는 함수의 이름(웹 제어 MCP가 심는다).
  // 그런 칸은 지금 type이 text여도 password로 알린다(비밀번호 보기 버튼)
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
  // 버튼 글자로 쓰는 value만 읽는다. 입력 칸의 value는 속성도 값도 읽지 않는다
  const BUTTON_INPUTS = ['submit', 'button', 'image', 'reset'];
  const buttonValue = (el) => {
    if (el.tagName === 'BUTTON') return attr(el, 'value');
    if (el.tagName === 'INPUT' && BUTTON_INPUTS.includes((attr(el, 'type') || '').toLowerCase())) return attr(el, 'value');
    return null;
  };
  const all = Array.from(document.querySelectorAll(SEL)).filter(visible);
  const describe = (el) => {
    const r = el.getBoundingClientRect();
    const form = el.form || el.closest('form');
    const i = all.indexOf(el);
    return Object.assign(inputInfo(el), {
      ref: i >= 0 ? 'ref_' + (i + 1) : null,
      text: clean(el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' ? '' : el.innerText || el.textContent),
      value: buttonValue(el),
      disabled: !!el.disabled || (attr(el, 'aria-disabled') || '').toLowerCase() === 'true',
      title: attr(el, 'title'),
      href: el.tagName === 'A' ? el.href : null,
      x: Math.round(r.left + r.width / 2),
      y: Math.round(r.top + r.height / 2),
      form: form ? {
        role: attr(form, 'role'),
        action: form.action || null,
        method: (attr(form, 'method') || 'get').toLowerCase(),
        inputs: Array.from(form.querySelectorAll('input,textarea')).map(inputInfo),
      } : null,
    });
  };
  if (arg.mode === 'list') return all.map(describe);
  let el = arg.mode === 'focused' ? document.activeElement : document.elementFromPoint(arg.x, arg.y);
  if (!el || el === document.body || el === document.documentElement) return null;
  el = el.closest(SEL) || el;
  if (el.tagName === 'LABEL' && el.control) el = el.control;
  return describe(el);
}`;
