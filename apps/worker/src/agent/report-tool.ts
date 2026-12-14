// 결과 보고 도구 report_findings(03의 10절, 05의 2절 AgentReport).
// Claude가 낸 보고를 그대로 믿지 않는다. 모양을 검사하고, 근거 검사(gradeReport)로 상태를 서버가 매긴다.
import {
  gradeReport,
  type AgentReport,
  type BookingKind,
  type GradeOptions,
  type LookupResult,
  type PageRecord,
} from '@needed/lookup';
import type { ToolDefinition } from '../claude/client';

export const REPORT_TOOL_NAME = 'report_findings';
export const QUOTE_MAX = 200;
const TEXT_MAX = 500;
const NOT_FOUND_MAX = 30;

export const FIELD_NAMES = [
  'name',
  'address',
  'hours',
  'closedDays',
  'parking',
  'travel',
  'reviewSummary',
  'waiting',
  'booking',
] as const satisfies readonly (keyof LookupResult['fields'])[];

type FieldName = (typeof FIELD_NAMES)[number];
type Finding = AgentReport['findings'][number];

const BOOKING_KINDS: readonly BookingKind[] = ['required', 'available', 'walk-in'];

const VALUE_GUIDE = [
  'value 모양:',
  'name, address, parking, reviewSummary, waiting: 글.',
  'hours: { hours: [{ days: [0~6, 0=일요일], open: "HH:MM", close: "HH:MM" }], text: "09:00~22:00" }.',
  'closedDays: 쉬는 요일 숫자 목록(0=일요일). 쉬는 날이 없으면 [].',
  'travel: { minutes, meters(모르면 null), mode: "car" 또는 "walk" }.',
  'booking: { kind: "required"(예약 필수) | "available"(예약 가능) | "walk-in"(예약 없이), url: 예약 안내 페이지 주소 또는 null }.',
].join(' ');

/** Claude에게 넘기는 도구 정의. 상태 칸은 없다 */
export function reportToolDefinition(): ToolDefinition {
  return {
    name: REPORT_TOOL_NAME,
    description:
      '알아본 결과를 보고하고 끝낸다. 값마다 이번에 직접 연 페이지의 주소와 그 페이지의 문구를 그대로 적는다. ' +
      '문구에는 값의 시각·숫자·주소·요일이 그대로 들어 있어야 한다. 문구는 한 문장 정도로 넉넉히 옮긴다. ' +
      `문구가 없는 값은 적지 않는다. 찾지 못한 것은 notFound에 적는다. ${VALUE_GUIDE}`,
    input_schema: {
      type: 'object',
      properties: {
        findings: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              field: { type: 'string', enum: [...FIELD_NAMES] },
              value: { description: '칸마다 모양이 다르다. 도구 설명을 본다' },
              sourceUrl: { type: 'string', description: '이번에 직접 연 페이지 주소(http 또는 https)' },
              quote: { type: 'string', maxLength: QUOTE_MAX, description: '그 페이지에서 그대로 옮긴 문구' },
            },
            required: ['field', 'value', 'sourceUrl', 'quote'],
          },
        },
        notFound: { type: 'array', items: { type: 'string' }, description: '찾지 못한 것. 예: "주차 요금"' },
      },
      required: ['findings', 'notFound'],
    },
  };
}

export type ParseReportResult = { ok: true; report: AgentReport } | { ok: false; errors: string[] };

/** 모양 검사. 하나라도 틀리면 보고 전체를 거부한다. 상태 같은 다른 칸은 버린다 */
export function parseReport(input: unknown): ParseReportResult {
  const errors: string[] = [];
  if (!isRecord(input)) return { ok: false, errors: ['보고가 객체가 아니다'] };
  const { findings, notFound } = input;
  if (!Array.isArray(findings)) errors.push('findings가 목록이 아니다');
  if (!Array.isArray(notFound) || notFound.some((n) => typeof n !== 'string')) {
    errors.push('notFound가 글 목록이 아니다');
  } else if (notFound.length > NOT_FOUND_MAX) {
    errors.push(`notFound가 ${NOT_FOUND_MAX}개를 넘는다`);
  }
  if (errors.length > 0) return { ok: false, errors };

  const parsed: Finding[] = [];
  (findings as unknown[]).forEach((raw, i) => {
    const result = parseFinding(raw);
    if (typeof result === 'string') errors.push(`findings[${i}]: ${result}`);
    else parsed.push(result);
  });
  if (errors.length > 0) return { ok: false, errors };

  const report: AgentReport = {
    findings: parsed,
    notFound: (notFound as string[]).map((n) => n.trim().slice(0, TEXT_MAX)).filter((n) => n !== ''),
  };
  return { ok: true, report };
}

function parseFinding(raw: unknown): Finding | string {
  if (!isRecord(raw)) return '값이 객체가 아니다';
  const { field, value, sourceUrl, quote } = raw;
  if (typeof field !== 'string' || !(FIELD_NAMES as readonly string[]).includes(field)) {
    return `모르는 칸 이름: ${String(field)}`;
  }
  if (!isHttpUrl(sourceUrl)) return 'sourceUrl이 http·https 주소가 아니다';
  if (typeof quote !== 'string' || quote.trim() === '') return '문구가 없다';
  if ([...quote].length > QUOTE_MAX) return `문구가 ${QUOTE_MAX}자를 넘는다`;
  const checked = checkValue(field as FieldName, value);
  if (typeof checked === 'string') return `${field}: ${checked}`;
  return { field: field as FieldName, value: checked.value, sourceUrl: sourceUrl as string, quote };
}

/** 칸마다 값 모양을 본다. 맞으면 서버가 정리한 값을 돌려준다 */
function checkValue(field: FieldName, value: unknown): { value: unknown } | string {
  switch (field) {
    case 'name':
    case 'address':
    case 'parking':
    case 'reviewSummary':
    case 'waiting':
      if (typeof value !== 'string' || value.trim() === '') return '글이 아니다';
      if ([...value].length > TEXT_MAX) return `${TEXT_MAX}자를 넘는다`;
      return { value: value.trim() };
    case 'hours': {
      if (!isRecord(value) || !Array.isArray(value.hours) || typeof value.text !== 'string') return '영업시간 모양이 아니다';
      const hours = value.hours.map((h) =>
        isRecord(h) && isDayList(h.days) && h.days.length > 0 && isClock(h.open) && isClock(h.close)
          ? { days: [...h.days], open: h.open, close: h.close }
          : null,
      );
      if (hours.length === 0 || hours.some((h) => h === null)) return '영업시간 줄 모양이 아니다';
      return { value: { hours, text: value.text.trim().slice(0, TEXT_MAX) } };
    }
    case 'closedDays':
      return isDayList(value) ? { value: [...new Set(value)].sort((a, b) => a - b) } : '요일 숫자 목록이 아니다';
    case 'travel': {
      if (!isRecord(value)) return '길찾기 모양이 아니다';
      const { minutes, meters, mode } = value;
      if (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes < 0) return 'minutes가 0 이상의 수가 아니다';
      if (meters !== null && meters !== undefined && (typeof meters !== 'number' || !Number.isFinite(meters) || meters < 0)) {
        return 'meters가 0 이상의 수나 null이 아니다';
      }
      if (mode !== 'car' && mode !== 'walk') return 'mode가 car·walk가 아니다';
      // 브라우저로 찾은 값이다. 출처 종류는 서버가 정한다
      return { value: { minutes, meters: meters ?? null, mode, source: 'browser' } };
    }
    case 'booking': {
      if (!isRecord(value) || !BOOKING_KINDS.includes(value.kind as BookingKind)) return '예약 모양이 아니다';
      const url = value.url ?? null;
      if (url !== null && !isHttpUrl(url)) return '예약 주소가 http·https 주소가 아니다';
      return { value: { kind: value.kind, url } };
    }
  }
}

export interface BuiltFields {
  fields: LookupResult['fields'];
  notFound: string[];
  /** 연 적 없는 주소를 댄 값 수(RunLog.droppedFindings) */
  droppedFindings: number;
}

/** 근거 검사(WT02의 gradeReport)로 상태를 매겨 LookupResult.fields로 바꾼다 */
export function buildFields(
  report: AgentReport,
  pages: ReadonlyMap<string, PageRecord>,
  placeId: string | null,
  opts: GradeOptions = {},
): BuiltFields {
  const graded = gradeReport(report, pages, placeId, opts);
  return {
    // 칸 이름과 값 모양은 parseReport에서 보았다
    fields: graded.fields as LookupResult['fields'],
    notFound: graded.notFound,
    droppedFindings: graded.droppedFindings,
  };
}

function isHttpUrl(v: unknown): v is string {
  if (typeof v !== 'string') return false;
  try {
    const u = new URL(v);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

function isDayList(v: unknown): v is number[] {
  return Array.isArray(v) && v.every((d) => Number.isInteger(d) && d >= 0 && d <= 6);
}

function isClock(v: unknown): v is string {
  return typeof v === 'string' && /^([01]\d|2[0-4]):[0-5]\d$/.test(v);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
