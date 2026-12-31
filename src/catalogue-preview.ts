export const expectedCourseCodes = ["AZ-040T00", "MD-102T00", "MB-310T00-A", "MB-800T00-A"] as const;
type CourseCode = typeof expectedCourseCodes[number];
export type CataloguePreviewResult = {
  code: CourseCode;
  vendor: "microsoft";
  expectedTitle: string;
  title: string | null;
  days: null;
  published: boolean | null;
  status: "absent" | "verified" | "conflict";
};
export type CataloguePreview = {
  id: string;
  version: string;
  publicationEnabled: false;
  results: CataloguePreviewResult[];
};

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
const nonempty = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

export function validateCataloguePreview(value: unknown): CataloguePreview {
  const invalid = () => new Error("Unverified read-only catalogue preview.");
  if (!record(value) || value.publicationEnabled !== false ||
      !nonempty(value.id) || !nonempty(value.version) ||
      !Array.isArray(value.results) || value.results.length !== expectedCourseCodes.length) {
    throw invalid();
  }
  const codes = new Set<string>();
  for (const row of value.results) {
    if (!record(row) || !expectedCourseCodes.some(code => code === row.code) ||
        typeof row.code !== "string" || codes.has(row.code) ||
        row.vendor !== "microsoft" || !nonempty(row.expectedTitle) ||
        !(row.title === null || nonempty(row.title)) ||
        row.days !== null || !(row.published === null || typeof row.published === "boolean") ||
        !(row.status === "absent" || row.status === "verified" || row.status === "conflict")) {
      throw invalid();
    }
    if (row.status === "absent" && (row.title !== null || row.published !== null)) throw invalid();
    if (row.status === "verified" && (row.title !== row.expectedTitle || row.published !== true)) throw invalid();
    codes.add(row.code);
  }
  return value as CataloguePreview;
}
