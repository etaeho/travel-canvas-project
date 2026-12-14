// 결과 카드에 보일 줄을 만든다(03의 3절). 확인 상태는 서버가 정한 것을 글자로만 바꾼다.
import type { BookingKind, FieldValue, HoursValue, LookupResult, TravelValue } from '@needed/lookup';
import { sourceHost } from '../lib/format';
import { verificationBadge, type Badge } from '../lib/status';

const WEEKDAY = ['일', '월', '화', '수', '목', '금', '토'];

/** 출처가 없는 값의 출처 줄 */
export const NO_SOURCE = '출처 없음';

export interface CardSource {
  /** 누르면 열 주소. 카카오모빌리티처럼 주소가 없는 출처는 null */
  url: string | null;
  label: string;
}

export interface CardRow {
  /** field: 찾은 값, na: 해당 없음, note: 못 찾은 것 등 아래 줄 */
  kind: 'field' | 'na' | 'note';
  key: string;
  label: string;
  value: string;
  /** 확인 상태 글자. na·note 줄은 null */
  badge: Badge | null;
  /** 'MM-DD HH:MM'. 03의 표가 확인 시각을 붙이라는 줄만 */
  checkedAt: string | null;
  sources: CardSource[];
  /** 예약 페이지 */
  link?: { url: string; label: string };
}

/** ISO 시각 → 한국 시간 'MM-DD HH:MM'. 읽지 못하면 받은 그대로 */
export function kstShort(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso;
  const d = new Date(t + 9 * 3_600_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** ISO 시각 → 한국 시간 'HH:MM:SS'(AI 작업 화면의 걸음) */
export function kstTime(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso;
  return new Date(t + 9 * 3_600_000).toISOString().slice(11, 19);
}

/** 100000 → '1분 40초' */
export function durationLabel(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(s / 60);
  const rest = s % 60;
  if (m === 0) return `${rest}초`;
  return rest === 0 ? `${m}분` : `${m}분 ${rest}초`;
}

export function remainingLabel(ms: number): string {
  return `남은 시간 ${durationLabel(Math.max(0, Math.ceil(ms / 1000) * 1000))}`;
}

const BOOKING: Record<BookingKind, string> = {
  required: '예약 필수',
  available: '예약 가능',
  'walk-in': '예약 없이 입장',
};

const meters = (m: number) => (m >= 1000 ? `${(Math.round(m / 100) / 10).toString()}km` : `${Math.round(m)}m`);

function travelText(v: TravelValue): string {
  const head = `${v.mode === 'walk' ? '걸어서' : '차로'} ${v.minutes}분`;
  return v.meters === null ? head : `${head}, ${meters(v.meters)}`;
}

export function closedText(days: number[]): string {
  const sorted = [...new Set(days)].filter((d) => d >= 0 && d <= 6).sort((a, b) => a - b);
  if (sorted.length === 0) return '없음';
  return `매주 ${sorted.map((d) => WEEKDAY[d]).join('·')}요일`;
}

function sourcesOf(field: FieldValue<unknown>, travel?: TravelValue | null): CardSource[] {
  const urls = [field.sourceUrl, ...(field.more ?? []).map((m) => m.sourceUrl)].filter((u): u is string => !!u);
  const out: CardSource[] = [...new Set(urls)].map((url) => ({ url, label: sourceHost(url) }));
  if (out.length === 0 && travel?.source === 'kakao-mobility') return [{ url: null, label: '카카오모빌리티' }];
  return out.length > 0 ? out : [{ url: null, label: NO_SOURCE }];
}

type FieldKey = keyof LookupResult['fields'];

/** 카드 줄 차례(03의 3절 표). 이름은 표에 없지만 맞는 곳을 찾았는지 보이려고 맨 앞에 둔다 */
const ORDER: { key: FieldKey; label: string; time: boolean }[] = [
  { key: 'name', label: '이름', time: false },
  { key: 'hours', label: '영업시간', time: true },
  { key: 'closedDays', label: '휴무일', time: true },
  { key: 'address', label: '주소', time: false },
  { key: 'parking', label: '주차', time: false },
  { key: 'travel', label: '앞 장소에서', time: false },
  { key: 'reviewSummary', label: '후기 요지', time: false },
  { key: 'waiting', label: '웨이팅', time: false },
  { key: 'booking', label: '예약', time: false },
];

function valueText(key: FieldKey, value: unknown): string {
  switch (key) {
    case 'hours':
      return (value as HoursValue).text;
    case 'closedDays':
      return closedText(value as number[]);
    case 'travel':
      return travelText(value as TravelValue);
    case 'reviewSummary':
      // AI가 쓴 요약이라 따옴표로 묶는다(03의 문구 원칙)
      return `"${String(value)}"`;
    case 'booking':
      return BOOKING[(value as { kind: BookingKind }).kind] ?? '예약 정보';
    default:
      return String(value);
  }
}

/** 결과 카드의 줄. 하지 않은 일은 줄이 없다 */
export function fieldRows(result: LookupResult): CardRow[] {
  const rows: CardRow[] = [];
  const stay = result.request.place.category === 'stay';
  for (const { key, label, time } of ORDER) {
    const field = result.fields[key];
    if (field === undefined) continue;
    const shown = key === 'hours' && stay ? '체크인·체크아웃' : label;
    if (field === 'not-applicable') {
      rows.push({ kind: 'na', key, label: shown, value: '해당 없음', badge: null, checkedAt: null, sources: [] });
      continue;
    }
    const f = field as FieldValue<unknown>;
    const found = f.value !== null && f.value !== undefined;
    const row: CardRow = {
      kind: 'field',
      key,
      label: shown,
      value: found ? valueText(key, f.value) : '찾지 못함',
      badge: verificationBadge(f.status),
      checkedAt: time && f.checkedAt ? kstShort(f.checkedAt) : null,
      sources: sourcesOf(f, key === 'travel' && found ? (f.value as TravelValue) : null),
    };
    if (key === 'booking' && found) {
      const url = (f.value as { url: string | null }).url;
      if (url && /^https?:\/\//i.test(url)) row.link = { url, label: '예약 페이지 열기' };
    }
    rows.push(row);
  }
  const note = (key: string, label: string, value: string): CardRow => ({
    kind: 'note',
    key,
    label,
    value,
    badge: null,
    checkedAt: null,
    sources: [],
  });
  if (result.notFound.length > 0) rows.push(note('notFound', '못 찾은 것', result.notFound.join(', ')));
  if (result.blockedHosts.length > 0) {
    rows.push(note('blocked', '막혀서 못 본 곳', [...new Set(result.blockedHosts.map((b) => b.label || b.host))].join(', ')));
  }
  const when = kstShort(result.finishedAt);
  rows.push(
    note('checked', '알아본 시각', result.fromCache ? `${when}에 알아본 결과` : `${when} · ${durationLabel(result.durationMs)} 걸림`),
  );
  return rows;
}

/** 찾은 값이 하나라도 있는가. 해당 없음은 찾은 값이 아니다 */
export function hasFindings(result: LookupResult): boolean {
  return Object.values(result.fields).some(
    (f) => f !== undefined && f !== 'not-applicable' && f.value !== null && f.value !== undefined,
  );
}

/** 카드 맨 위의 한 줄(03의 S3, S4, S8, S12). 잘 끝났으면 null */
export function resultHeadline(result: LookupResult): string | null {
  if (result.endedBy === 'refused') return '이 장소는 AI가 알아보지 못했습니다';
  if (result.endedBy === 'cancelled') return '멈췄습니다';
  if (result.endedBy === 'time-limit' || result.endedBy === 'action-limit') return '시간이 다 되어 찾은 것까지만 보여 드립니다';
  if (!hasFindings(result)) return '찾은 것이 없습니다';
  return null;
}
