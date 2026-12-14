// 한국 시간 ISO 8601 글. 예: 2026-12-05T10:00:00+09:00
export function kstIso(date: Date): string {
  const shifted = new Date(date.getTime() + 9 * 3_600_000);
  return `${shifted.toISOString().slice(0, 19)}+09:00`;
}
