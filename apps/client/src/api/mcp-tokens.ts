"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";

type Call = { at: string; toolName: string; errorCode: string | null };
export type ConnectionActivity = {
  extendedCatalog: boolean;
  lastRead: Call | null;
  lastFailure: Call | null;
};

export type McpAccessTokenSummary = ConnectionActivity & {
  id: string;
  name: string;
  tokenPrefix: string;
  scopes: string[];
  createdAt: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
  status: "active" | "expired" | "revoked";
};

export type McpAccessTokenListResponse = {
  tokens: McpAccessTokenSummary[];
  allowedScopes: string[];
  defaultScopes: string[];
  maxActiveTokens: number;
  defaultExpiresInDays: number;
  maxExpiresInDays: number;
  allowNeverExpire?: boolean;
};

export type CreateMcpAccessTokenInput = {
  name: string;
  scopes: string[];
  expiresInDays: number | null;
};

export type CreateMcpAccessTokenResponse = {
  token: string;
  accessToken: Omit<McpAccessTokenSummary, "lastRead" | "lastFailure">;
};

export type McpAthleteMemoryPreview = {
  name: "athlete.md";
  markdown: string;
  version: number;
  updatedAt: string;
  maxLength: number;
};

export type McpAuditLogEntry = {
  id: string;
  occurredAt: string;
  toolName: string;
  status: "success" | "denied" | "error";
  errorCode: string | null;
  durationMs: number;
  authType: "personal_access_token" | "oauth2" | "unknown";
  clientLabel: string | null;
  tokenPrefix: string | null;
};

export type McpAuditLogListResponse = {
  items: McpAuditLogEntry[];
};

const MCP_TOKENS_QUERY_KEY = ["mcp", "access-tokens"] as const;
const MCP_MEMORY_QUERY_KEY = ["mcp", "athlete-memory-summary"] as const;
const MCP_AUDIT_LOGS_QUERY_KEY = ["mcp", "audit-logs"] as const;

export function useMcpAccessTokens(enabled = true) {
  return useQuery({
    queryKey: MCP_TOKENS_QUERY_KEY,
    refetchInterval: 60_000,
    enabled,
    queryFn: () =>
      apiFetch<McpAccessTokenListResponse>("/mcp/tokens", {
        cache: "no-store",
      }),
  });
}

export function useCreateMcpAccessToken() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (
      payload: CreateMcpAccessTokenInput,
    ): Promise<CreateMcpAccessTokenResponse> => {
      const response = await apiFetch<CreateMcpAccessTokenResponse>(
        "/mcp/tokens",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      if (!response?.token || !response.accessToken) {
        throw new Error("Empty MCP access token response");
      }
      return response;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: MCP_TOKENS_QUERY_KEY });
    },
  });
}

export function useRevokeMcpAccessToken() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ id: string; revoked: boolean }>(
        `/mcp/tokens/${encodeURIComponent(id)}`,
        { method: "DELETE" },
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: MCP_TOKENS_QUERY_KEY });
    },
  });
}

export function useMcpMemorySummary(enabled = true) {
  return useQuery({
    queryKey: MCP_MEMORY_QUERY_KEY,
    enabled,
    retry: false,
    meta: { errorSurface: "silent" },
    queryFn: () =>
      apiFetch<McpAthleteMemoryPreview>("/athlete-memory/document", {
        cache: "no-store",
        suppressErrorToast: true,
      }),
  });
}

export function useMcpAuditLogs(limit = 20, enabled = true) {
  return useQuery({
    queryKey: [...MCP_AUDIT_LOGS_QUERY_KEY, limit] as const,
    enabled,
    retry: false,
    meta: { errorSurface: "silent" },
    queryFn: () =>
      apiFetch<McpAuditLogListResponse>(`/mcp/audit-logs?limit=${limit}`, {
        cache: "no-store",
        suppressErrorToast: true,
      }),
  });
}
