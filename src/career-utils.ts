import type { CareerApplication } from "./career-api";

export function safeCareerCsvCell(value: unknown): string {
  const raw = String(value ?? "");
  const guarded = /^[\s\u0000-\u001f]*[=+\-@]/.test(raw) || /^[\t\r\n]/.test(raw)
    ? "'" + raw : raw;
  return '"' + guarded.replaceAll('"', '""') + '"';
}
export function careerCsv(records: CareerApplication[]): string {
  const heading = ["Record ID", "Position", "Employer", "Official URL", "My status", "Created UTC", "Updated UTC"];
  const rows = records.map(record => [record.id, record.title, record.employer, record.url, record.status, record.createdAt, record.updatedAt]);
  return "\ufeff" + [heading, ...rows].map(row => row.map(safeCareerCsvCell).join(",")).join("\r\n") + "\r\n";
}
export function filterCareerRecords(records: CareerApplication[], query: string): CareerApplication[] {
  const q = query.trim().toLocaleLowerCase();
  return records.filter(record =>
    !q || [record.title, record.employer, record.status].some(text => text.toLocaleLowerCase().includes(q))
  ).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.title.localeCompare(b.title));
}
export function careerSummary(records: CareerApplication[]) {
  return {
    total: records.length,
    active: records.filter(record => ["Saved", "Applied", "Interview", "Offer"].includes(record.status)).length,
    interviews: records.filter(record => record.status === "Interview").length,
    offers: records.filter(record => record.status === "Offer").length
  };
}
