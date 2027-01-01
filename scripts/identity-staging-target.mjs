// No operational requests are permitted until the target is proven staging-only.
const permitted = new Set([
  "https://portal-identity-staging.skunkworksacademy.com",
  "https://jobs-identity-staging.skunkworksacademy.com"
]);

function originOnly(value) {
  if (typeof value !== "string" || !value.trim()) throw new Error("An explicit HTTPS staging origin is required.");
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash || url.port) {
    throw new Error("Expected an HTTPS origin without credentials, path, query, fragment or port.");
  }
  return url;
}

export function validateStagingTargets(staging, direct) {
  const base = originOnly(staging);
  if (!permitted.has(base.origin)) throw new Error("Only the dedicated Portal and Jobs identity staging origins may be verified.");
  const apiBase = direct ? originOnly(direct) : null;
  if (apiBase && (!apiBase.hostname.endsWith(".azurewebsites.net") || !apiBase.hostname.includes("identity-staging-"))) {
    throw new Error("Direct origin must be a dedicated identity-staging Azure Functions host verified from ARM metadata.");
  }
  return { base, apiBase };
}
