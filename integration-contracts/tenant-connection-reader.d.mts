/** Public TypeScript boundary for the existing server-only JavaScript reader. */
export interface IntegrationReadStore {
  get(collection: string, key: string): Promise<unknown>;
  list(collection: string, prefix: string): Promise<unknown[]>;
}

export interface ConnectionSummary {
  id: string;
  provider: string;
  label: string;
  enabled: boolean;
  version: number;
}

export type ConnectionReadResult =
  | { ok: true; connections: ConnectionSummary[] }
  | { ok: false; reason: "denied" };

export function createTenantConnectionReader<Request>(options: {
  authenticate(request: Request): Promise<{ tenantId?: string; subject?: string } | null | undefined>;
  store: IntegrationReadStore;
  now?: () => number;
}): Readonly<{
  list(request: Request, organizationId: string): Promise<ConnectionReadResult>;
}>;
