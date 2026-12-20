// Product permissions for the MCP resource, separate from OIDC identity claims
// and from personal token presets.
export const basicAnalysis = [
  "profile:read",
  "offline_access",
  "training:read",
  "activity:read",
  "plan:read",
  "competition:read",
];
export const readOnly = [...basicAnalysis, "health:read", "memory:read"];
export const allPermissions = [
  ...readOnly,
  "memory:propose",
  "plan:propose",
  "delivery:propose",
];
export const defaultTokenScopes = basicAnalysis.filter(
  (scope) => scope !== "offline_access",
);
export const allowedTokenScopes = allPermissions.filter(
  (scope) => scope !== "offline_access",
);
export const identityScopes = ["openid", "profile", "email"];
export const mcpScopes = [...identityScopes, ...allPermissions];

export function codexLogin(scopes: string[]) {
  return `codex mcp login <server-name> --scopes ${scopes.join(",")}`;
}

const prerequisites: Record<string, string[]> = {
  "memory:propose": ["memory:read"],
  "plan:propose": ["plan:read"],
  "delivery:propose": ["plan:read", "profile:read"],
};
export function requiresMemoryRead(scopes: readonly string[]) {
  return scopes.includes("memory:propose") && !scopes.includes("memory:read");
}

export function effectiveMcpScopes(scopes: readonly string[]) {
  return scopes.filter(
    (scope) =>
      mcpScopes.includes(scope) &&
      (prerequisites[scope] ?? []).every((required) =>
        scopes.includes(required),
      ),
  );
}

export function canApproveMcp(scopes: readonly string[]) {
  return (
    scopes.some((scope) => scope !== "offline_access") &&
    effectiveMcpScopes(scopes).length === scopes.length
  );
}
