// 문구가 값을 받치는가(05의 4-4절 2단계 보강, 검수 지적).
// 공식 페이지에 있는 문구라도 값과 상관없으면 근거가 아니다.
// 값에서 핵심 조각(시각, 숫자, 주소 알맹이, 요일, 예약 종류, 이름)을 뽑아 문구에 모두 있는지 본다.

import { normalizeAddress } from './conflicts';

/**
 * full: 값을 받친다. capped: 받치지만 일부 확인까지(글로 적는 칸, 핵심 조각을 뽑지 못한 값).
 * none: 받치지 않는다.
 */
export type Support = 'full' | 'capped' | 'none';

/** 공백을 뺀 문구가 이보다 짧으면 공식 페이지여도 일부 확인까지 */
export const MIN_QUOTE_CHARS = 8;

/** 글로 적는 칸. 요약이라 문구와 뜻이 같은지 서버가 가릴 수 없다 */
const FREE_TEXT_FIELDS = new Set(['parking', 'reviewSummary', 'waiting']);

const DAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'];
const NO_CLOSED_DAY_WORDS = ['연중무휴', '무휴', '휴무없', '휴무일없', '휴관일없', '쉬는날없', '휴일없'];
const BOOKING_WORDS: Record<string, string[]> = {
  required: ['예약필수', '사전예약', '예약제', '반드시예약', '예약후', '예약하셔야', '예약해야'],
  available: ['예약'],
  'walk-in': ['예약없이', '예약불필요', '예약을받지', '예약은받지', '예약안받', '현장', '선착순'],
};

const compact = (s: string) => s.replace(/\s+/g, '').toLowerCase();

/** 시각을 '9:00' 꼴로. "09:00", "9:00", "9시", "9시 30분", "9시반"을 받는다 */
function timesOf(text: string): { times: Set<string>; rest: string } {
  const times = new Set<string>();
  const t = compact(text);
  let rest = t.replace(/(\d{1,2}):(\d{2})/g, (_, h: string, m: string) => {
    times.add(`${Number(h)}:${m}`);
    return ' ';
  });
  rest = rest.replace(/(\d{1,2})시(?!간)(?:(\d{1,2})분|(반))?/g, (_, h: string, m?: string, half?: string) => {
    const mm = half ? '30' : String(Number(m ?? '0')).padStart(2, '0');
    times.add(`${Number(h)}:${mm}`);
    return ' ';
  });
  return { times, rest };
}

/** 시각을 뺀 나머지의 숫자. 천 단위 쉼표는 뗀다 */
function numbersOf(rest: string): Set<string> {
  const out = new Set<string>();
  for (const m of rest.matchAll(/\d+(?:[.,]\d+)*/g)) {
    out.add(m[0].replace(/,(?=\d{3}\b)/g, '').replace(/,/g, ''));
  }
  return out;
}

function tokensOf(text: string): { times: Set<string>; numbers: Set<string> } {
  const { times, rest } = timesOf(text);
  return { times, numbers: numbersOf(rest) };
}

/** 값의 글 조각(시각·숫자)이 모두 문구에 있는가. 조각이 없으면 null */
function tokensSupported(valueText: string, quote: string): boolean | null {
  const v = tokensOf(valueText);
  if (v.times.size === 0 && v.numbers.size === 0) return null;
  const q = tokensOf(quote);
  for (const t of v.times) if (!q.times.has(t)) return false;
  for (const n of v.numbers) if (!q.numbers.has(n)) return false;
  return true;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** 영업시간 값에서 시각이 든 글을 모은다. 요일 번호는 넣지 않는다 */
function hoursText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (!isRecord(value)) return '';
  const parts: string[] = [];
  if (Array.isArray(value.hours)) {
    for (const h of value.hours) {
      if (isRecord(h)) parts.push(String(h.open ?? ''), String(h.close ?? ''));
    }
  }
  if (typeof value.text === 'string') parts.push(value.text);
  return parts.join(' ');
}

function fromTokens(valueText: string, quote: string, ifNoTokens: Support): Support {
  const ok = tokensSupported(valueText, quote);
  if (ok === null) return ifNoTokens;
  return ok ? 'full' : 'none';
}

/** 칸마다 문구가 값을 받치는지 본다. 모르는 모양은 일부 확인까지 */
export function quoteSupport(field: string, value: unknown, quote: string): Support {
  const q = compact(quote);

  if (FREE_TEXT_FIELDS.has(field)) {
    // 글 칸: 숫자·시각이 있으면 문구에 있어야 하고, 있어도 일부 확인까지
    if (typeof value !== 'string') return 'capped';
    return tokensSupported(value, quote) === false ? 'none' : 'capped';
  }

  switch (field) {
    case 'name': {
      if (typeof value !== 'string' || compact(value) === '') return 'capped';
      return q.includes(compact(value)) ? 'full' : 'none';
    }
    case 'address': {
      if (typeof value !== 'string') return 'capped';
      const core = normalizeAddress(value).toLowerCase();
      if (core === '') return 'none';
      if (!q.includes(core)) return 'none';
      return tokensSupported(value, quote) === false ? 'none' : 'full';
    }
    case 'hours':
      return fromTokens(hoursText(value), quote, 'capped');
    case 'closedDays': {
      if (!Array.isArray(value)) return 'capped';
      if (value.length === 0) return NO_CLOSED_DAY_WORDS.some((w) => q.includes(w)) ? 'full' : 'none';
      const all = value.every((d) => typeof d === 'number' && q.includes(`${DAY_NAMES[d] ?? '?'}요일`));
      return all ? 'full' : 'none';
    }
    case 'travel': {
      if (!isRecord(value) || typeof value.minutes !== 'number') return 'capped';
      return tokensOf(quote).numbers.has(String(value.minutes)) ? 'full' : 'none';
    }
    case 'booking': {
      if (!isRecord(value) || typeof value.kind !== 'string') return 'capped';
      const words = BOOKING_WORDS[value.kind];
      if (!words) return 'capped';
      // "예약 없이"가 있으면 "예약 가능"을 받치지 않는다
      if (value.kind === 'available' && BOOKING_WORDS['walk-in']!.some((w) => w !== '현장' && w !== '선착순' && q.includes(w))) {
        return 'none';
      }
      return words.some((w) => q.includes(w)) ? 'full' : 'none';
    }
    default:
      return typeof value === 'string' ? fromTokens(value, quote, 'capped') : 'capped';
  }
}

/** 공백을 뺀 문구 글자 수 */
export function quoteLength(quote: string): number {
  return [...quote.replace(/\s+/g, '')].length;
}
