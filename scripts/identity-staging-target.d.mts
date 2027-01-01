export function validateStagingTargets(
  staging: string | undefined,
  direct?: string
): { base: URL; apiBase: URL | null };
