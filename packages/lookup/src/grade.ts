// 근거 검사와 확인 상태(05의 4-4절). 브라우저에 기대지 않는 순수 함수다.
// 상태는 서버만 정한다. 보고에 상태나 출처 종류가 들어 있어도 읽지 않는다.

import { isOfficialHost } from './official-hosts';
import { MIN_QUOTE_CHARS, quoteLength, quoteSupport } from './support';
import type { AgentReport, FieldStatus, FieldValue, PageRecord } from './types';

export type Finding = AgentReport['findings'][number];
export type FieldName = Finding['field'];

export interface GradeOptions {
  /** 시험용 가짜 공식 호스트(isOfficialHost의 extraHosts) */
  extraHosts?: readonly string[];
}

export interface GradedFinding {
  field: FieldName;
  /** null이면 광고 페이지라 근거에서 뺐다 */
  value: FieldValue<unknown> | null;
  /** 광고 페이지라 뺐는가 */
  sponsored: boolean;
  /** 연 적 없는 주소라 droppedFindings에 세는가 */
  dropped: boolean;
}

export interface GradedReport {
  fields: Partial<Record<FieldName, FieldValue<unknown>>>;
  notFound: string[];
  /** 연 적 없는 주소를 댄 값 수(RunLog.droppedFindings) */
  droppedFindings: number;
  /** 광고 페이지라 뺀 값 수 */
  sponsoredFindings: number;
}

/** 문구 찾기용. 공백, 줄바꿈, 전각 공백을 모두 없앤다. 대소문자는 그대로 둔다 */
export function normalizeForQuote(text: string): string {
  return text.replace(/\s+/g, '');
}

function unverified(value: unknown): FieldValue<unknown> {
  // 근거가 없으므로 출처와 문구를 붙이지 않는다. 출처를 열었을 때 값이 없으면 안 되기 때문이다.
  return { value, status: 'unverified', sourceUrl: null, quote: null, checkedAt: null };
}

export function gradeField(
  finding: Finding,
  pages: ReadonlyMap<string, PageRecord>,
  placeId: string | null,
  opts: GradeOptions = {},
): GradedFinding {
  // 보고에서 쓰는 칸은 이 넷뿐이다. 그 밖의 칸(status 등)은 버린다.
  const { field, value, sourceUrl, quote } = finding;
  const base = { field, sponsored: false, dropped: false };

  // 1. 이번에 연 페이지가 아니면 근거가 없다.
  const page = typeof sourceUrl === 'string' ? pages.get(sourceUrl) : undefined;
  if (!page) return { ...base, value: unverified(value), dropped: true };

  // 2. 문구가 서버가 읽은 글에 그대로 있어야 한다.
  const q = typeof quote === 'string' ? normalizeForQuote(quote) : '';
  if (q === '' || !normalizeForQuote(page.text).includes(q)) {
    return { ...base, value: unverified(value) };
  }

  // 3. 광고 페이지는 근거로 쓰지 않는다.
  if (page.sponsored) return { ...base, value: null, sponsored: true };

  // 3-1. 문구가 값을 받쳐야 한다(검수 지적). 시각·숫자·주소 알맹이 등이 문구에 없으면 근거가 아니다.
  const support = quoteSupport(field, value, quote as string);
  if (support === 'none') return { ...base, value: unverified(value) };

  // 4. 공식 출처면 확인됨, 아니면 일부 확인.
  //    글 칸(리뷰 요약 등), 핵심 조각을 뽑지 못한 값, 너무 짧은 문구는 일부 확인까지.
  const official = isOfficialHost(page.url, placeId, opts.extraHosts);
  const capped = support === 'capped' || quoteLength(quote as string) < MIN_QUOTE_CHARS;
  const status: FieldStatus = official && !capped ? 'verified' : 'partial';
  return {
    ...base,
    value: { value, status, sourceUrl: page.url, quote: quote as string, checkedAt: page.fetchedAt },
  };
}

const RANK: Record<FieldStatus, number> = { unverified: 0, partial: 1, verified: 2 };

function best(values: FieldValue<unknown>[]): FieldValue<unknown> {
  // 같은 상태면 먼저 온 것을 고른다.
  return values.reduce((a, b) => (RANK[b.status] > RANK[a.status] ? b : a));
}

/** 같은 값의 근거들을 대표 하나로 묶는다. 나머지 근거는 more에 둔다 */
function mergeSameValue(values: FieldValue<unknown>[]): FieldValue<unknown> {
  const top = best(values);
  const more = values
    .filter((v) => v !== top && v.sourceUrl !== null && v.quote !== null && v.checkedAt !== null)
    .map((v) => ({ sourceUrl: v.sourceUrl!, quote: v.quote!, checkedAt: v.checkedAt! }));
  return more.length > 0 ? { ...top, more } : { ...top };
}

function capAtPartial(status: FieldStatus): FieldStatus {
  return status === 'verified' ? 'partial' : status;
}

export function gradeReport(
  report: AgentReport,
  pages: ReadonlyMap<string, PageRecord>,
  placeId: string | null,
  opts: GradeOptions = {},
): GradedReport {
  let droppedFindings = 0;
  let sponsoredFindings = 0;
  const byField = new Map<FieldName, Map<string, FieldValue<unknown>[]>>();

  for (const finding of report.findings) {
    const g = gradeField(finding, pages, placeId, opts);
    if (g.dropped) droppedFindings += 1;
    if (g.sponsored) sponsoredFindings += 1;
    if (!g.value) continue;
    // 값이 같은지는 JSON 모양으로 본다.
    const key = JSON.stringify(g.value.value) ?? 'undefined';
    const groups = byField.get(g.field) ?? new Map<string, FieldValue<unknown>[]>();
    groups.set(key, [...(groups.get(key) ?? []), g.value]);
    byField.set(g.field, groups);
  }

  const fields: GradedReport['fields'] = {};
  for (const [field, groups] of byField) {
    const merged = [...groups.values()].map(mergeSameValue);
    const top = best(merged);
    if (merged.length === 1) {
      fields[field] = top;
      continue;
    }
    // 출처끼리 값이 다르면 대표는 일부 확인을 넘지 않는다.
    fields[field] = {
      ...top,
      status: capAtPartial(top.status),
      disagreeing: merged.filter((v) => v !== top),
    };
  }

  return { fields, notFound: [...report.notFound], droppedFindings, sponsoredFindings };
}
