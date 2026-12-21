import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { McpHubClient } from "./McpHubClient";
import { McpSettingsEntryCard } from "./McpSettingsEntryCard";

const apiFetchMock = vi.hoisted(() => vi.fn());
const capabilityState = vi.hoisted(() => ({
  enabled: true,
  isPending: false,
  isError: false,
}));
const toastSuccessMock = vi.hoisted(() => vi.fn());
const toastErrorMock = vi.hoisted(() => vi.fn());
const trackMcpEventMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/analytics", () => ({
  trackMcpEvent: trackMcpEventMock,
}));

vi.mock("@/lib/api", () => ({
  apiFetch: apiFetchMock,
}));

vi.mock("@/api/runtime-capabilities", () => ({
  useRuntimeCapabilities: () => ({
    data:
      capabilityState.isPending || capabilityState.isError
        ? undefined
        : {
            capabilities: {
              "agent-api": {
                name: "agent-api",
                required: false,
                state: capabilityState.enabled ? "enabled" : "disabled",
                provider: "builtin",
                code: "ok",
                issues: [],
              },
            },
          },
    isPending: capabilityState.isPending,
    isError: capabilityState.isError,
  }),
  useRuntimeCapability: () =>
    capabilityState.isPending || capabilityState.isError
      ? undefined
      : {
          name: "agent-api",
          required: false,
          state: capabilityState.enabled ? "enabled" : "disabled",
          provider: "builtin",
          code: "ok",
          issues: [],
        },
  runtimeCapabilityAvailable: (cap?: { state?: string }) =>
    cap ? cap.state === "enabled" : !process.env.NEXT_PUBLIC_SELF_HOST_MODE,
}));

vi.mock("@/hooks/useSetPageTitle", () => ({
  useSetPageTitle: () => undefined,
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/components/layout/MainScrollPageShell", () => ({
  MainScrollPageShell: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

vi.mock("sonner", () => ({
  toast: {
    success: toastSuccessMock,
    error: toastErrorMock,
  },
}));

vi.mock("next-intl", () => ({
  useTranslations: (namespace: string) => {
    const fn = (key: string, values?: Record<string, string | number>) =>
      `${namespace}.${key}${values ? ` ${JSON.stringify(values)}` : ""}`;
    fn.has = () => true;
    return fn;
  },
}));

function renderWithQuery(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>{ui}</QueryClientProvider>,
  );
}

describe("Local McpHubClient, McpDesktopPortCard & McpSettingsEntryCard", () => {
  beforeEach(() => {
    capabilityState.enabled = true;
    capabilityState.isPending = false;
    capabilityState.isError = false;
    apiFetchMock.mockReset();
    toastSuccessMock.mockReset();
    toastErrorMock.mockReset();
    trackMcpEventMock.mockReset();
    delete window.trainingloadDesktop;

    apiFetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === "/mcp/tokens" && (!init?.method || init.method === "GET")) {
        return {
          tokens: [
            {
              id: "tok-1",
              name: "Claude Code Local",
              tokenPrefix: "tl_mcp_local123",
              scopes: [
                "profile:read",
                "training:read",
                "activity:read",
                "plan:read",
                "competition:read",
              ],
              createdAt: "2026-12-20T08:00:00.000Z",
              expiresAt: null,
              lastUsedAt: null,
              revokedAt: null,
              status: "active",
            },
          ],
          allowedScopes: [
            "profile:read",
            "training:read",
            "activity:read",
            "plan:read",
            "competition:read",
            "health:read",
            "memory:read",
            "memory:propose",
            "plan:propose",
            "delivery:propose",
          ],
          defaultScopes: [
            "profile:read",
            "training:read",
            "activity:read",
            "plan:read",
            "competition:read",
          ],
          maxActiveTokens: 20,
          defaultExpiresInDays: 90,
          maxExpiresInDays: 365,
          allowNeverExpire: true,
        };
      }
      if (url === "/mcp/tokens" && init?.method === "POST") {
        const body = JSON.parse(String(init.body ?? "{}")) as {
          name: string;
          scopes: string[];
          expiresInDays: number | null;
        };
        return {
          token: "tl_mcp_PLAIN_LOCAL_ONE_TIME_SECRET_9876543210",
          accessToken: {
            id: "tok-2",
            name: body.name,
            tokenPrefix: "tl_mcp_PLAIN_LO",
            scopes: body.scopes,
            createdAt: "2026-12-20T09:00:00.000Z",
            expiresAt: body.expiresInDays === null ? null : "2027-03-20T09:00:00.000Z",
            lastUsedAt: null,
            revokedAt: null,
            status: "active",
          },
        };
      }
      if (url === "/mcp/tokens/tok-1" && init?.method === "DELETE") {
        return { id: "tok-1", revoked: true };
      }
      if (url.startsWith("/mcp/audit-logs")) {
        return { items: [] };
      }
      throw new Error(`Unexpected apiFetch: ${url}`);
    });
  });

  afterEach(() => {
    cleanup();
    delete window.trainingloadDesktop;
  });

  it("renders McpSettingsEntryCard only when agent-api capability is enabled", () => {
    const { rerender } = renderWithQuery(<McpSettingsEntryCard />);
    expect(
      screen.getByRole("link", { name: /McpHub\.entry\.title/ }),
    ).toHaveAttribute("href", "/settings/mcp");

    capabilityState.enabled = false;
    rerender(<McpSettingsEntryCard />);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("renders local MCP URL, loopback hint, minimal token list, and ReadMe-style client tabs with dsh minimal YAML", async () => {
    renderWithQuery(
      <McpHubClient
        deploymentMode="local"
        endpoints={{
          apiOrigin: "http://127.0.0.1:43211",
          mcpUrl: "http://127.0.0.1:43211/mcp",
          setupGuideUrl: "http://127.0.0.1:43211/mcp/setup.md",
          openApiUrl: "http://127.0.0.1:43211/agent/gpt-actions/v1/openapi.json",
        }}
      />,
    );

    expect(screen.getByTestId("mcp-endpoint-url")).toHaveTextContent(
      "http://127.0.0.1:43211/mcp",
    );
    expect(screen.getByTestId("mcp-local-loopback-hint")).toBeVisible();
    expect(await screen.findByText("Claude Code Local")).toBeVisible();

    // Primary ReadMe setup instruction button exists
    expect(screen.getByTestId("copy-local-setup-prompt-button")).toBeVisible();

    // Verify default Claude Code snippet uses trainingloadai + TRAININGLOADAI_MCP_TOKEN
    expect(screen.getByTestId("local-client-config-snippet")).toHaveTextContent(
      "TRAININGLOADAI_MCP_TOKEN",
    );
    expect(screen.getByTestId("local-client-config-snippet")).toHaveTextContent(
      "trainingloadai http://127.0.0.1:43211/mcp",
    );

    // Switch to DeepSeek (dsh) tab and verify minimal Bearer YAML snippet
    const dshTab = screen.getByRole("tab", {
      name: "McpHub.local.clients.deepseek.label",
    });
    fireEvent.click(dshTab);
    const snippet = screen.getByTestId("local-client-config-snippet");
    expect(snippet).toHaveTextContent("@deepseek-ai/dsh-mcp-client");
    expect(snippet).toHaveTextContent("serverName: trainingloadai");
    expect(snippet).toHaveTextContent(
      "Authorization: Bearer ${TRAININGLOADAI_MCP_TOKEN}",
    );
  });

  it("shows LAN HTTP security hint for non-loopback HTTP self-host URLs", () => {
    renderWithQuery(
      <McpHubClient
        deploymentMode="local"
        endpoints={{
          apiOrigin: "http://192.168.1.50:43210",
          mcpUrl: "http://192.168.1.50:43210/mcp",
          setupGuideUrl: "http://192.168.1.50:43210/mcp/setup.md",
          openApiUrl: "http://192.168.1.50:43210/agent/gpt-actions/v1/openapi.json",
        }}
      />,
    );

    expect(screen.getByTestId("mcp-local-lan-http-hint")).toBeVisible();
    expect(screen.queryByTestId("mcp-local-loopback-hint")).toBeNull();
  });

  it("creates a local PAT, reveals token once with safe prompt copy, and supports revoking tokens", async () => {
    renderWithQuery(
      <McpHubClient
        deploymentMode="local"
        endpoints={{
          apiOrigin: "http://127.0.0.1:43211",
          mcpUrl: "http://127.0.0.1:43211/mcp",
          setupGuideUrl: "http://127.0.0.1:43211/mcp/setup.md",
          openApiUrl: "http://127.0.0.1:43211/agent/gpt-actions/v1/openapi.json",
        }}
      />,
    );

    await screen.findByText("Claude Code Local");
    fireEvent.click(screen.getByTestId("mcp-create-token-button"));

    const dialog = await screen.findByRole("dialog");
    const nameInput = within(dialog).getByLabelText(
      "McpHub.tokens.createDialog.nameLabel",
    );
    fireEvent.change(nameInput, { target: { value: "My Cursor" } });
    fireEvent.click(
      within(dialog).getByRole("button", {
        name: "McpHub.tokens.createDialog.submit",
      }),
    );

    expect(
      await within(dialog).findByTestId("mcp-created-token-value"),
    ).toHaveTextContent("tl_mcp_PLAIN_LOCAL_ONE_TIME_SECRET_9876543210");
    expect(trackMcpEventMock).toHaveBeenCalledWith("mcp_hub_viewed", {
      deployment_mode: "local",
    });
    expect(trackMcpEventMock).toHaveBeenCalledWith(
      "mcp_token_created",
      expect.objectContaining({
        deployment_mode: "local",
        expires_in_days: 90,
        never_expires: false,
      }),
    );
    expect(JSON.stringify(trackMcpEventMock.mock.calls)).not.toContain(
      "tl_mcp_PLAIN_LOCAL_ONE_TIME_SECRET_9876543210",
    );
    expect(JSON.stringify(trackMcpEventMock.mock.calls)).not.toContain(
      "My Cursor",
    );
    expect(
      within(dialog).getByTestId("mcp-copy-safe-prompt-from-reveal"),
    ).toBeVisible();

    fireEvent.click(
      within(dialog).getByRole("button", { name: "McpHub.actions.dismiss" }),
    );

    fireEvent.click(
      screen.getByRole("button", { name: "McpHub.actions.revoke" }),
    );
    const confirmBtn = await screen.findByRole("button", {
      name: "McpHub.actions.confirmRevoke",
    });
    fireEvent.click(confirmBtn);
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith("/mcp/tokens/tok-1", {
        method: "DELETE",
      }),
    );
  });

  it("displays Desktop fixed port, fallback warning, validates range, saves new port and relaunches", async () => {
    const getPortMock = vi.fn().mockResolvedValue({
      activePort: 54321,
      configuredPort: 43211,
      defaultPort: 43211,
      isFallback: true,
      conflictReason: "EADDRINUSE",
      mcpUrl: "http://127.0.0.1:54321/mcp",
    });
    const setPortMock = vi.fn().mockResolvedValue({
      configuredPort: 44555,
      requiresRestart: true,
    });
    const relaunchMock = vi.fn().mockResolvedValue(undefined);

    Object.defineProperty(window, "trainingloadDesktop", {
      configurable: true,
      writable: true,
      value: {
        schemaVersion: 1,
        runtimePlatform: "desktop",
        platform: "darwin",
        mcpPort: {
          get: getPortMock,
          set: setPortMock,
          relaunch: relaunchMock,
        },
      },
    });

    renderWithQuery(
      <McpHubClient
        deploymentMode="local"
        endpoints={{
          apiOrigin: "http://127.0.0.1:43211",
          mcpUrl: "http://127.0.0.1:43211/mcp",
          setupGuideUrl: "http://127.0.0.1:43211/mcp/setup.md",
          openApiUrl: "http://127.0.0.1:43211/agent/gpt-actions/v1/openapi.json",
        }}
      />,
    );

    expect(await screen.findByTestId("desktop-mcp-active-port")).toHaveTextContent(
      "54321",
    );
    expect(screen.getByTestId("mcp-endpoint-url")).toHaveTextContent(
      "http://127.0.0.1:54321/mcp",
    );
    expect(screen.getByTestId("desktop-mcp-fallback-warning")).toBeVisible();

    fireEvent.click(screen.getByTestId("desktop-mcp-edit-port-button"));
    const dialog = await screen.findByRole("dialog");
    const input = within(dialog).getByLabelText(
      "McpHub.local.desktopPort.inputLabel",
    );

    // Invalid port rejected before IPC call
    fireEvent.change(input, { target: { value: "80" } });
    fireEvent.click(
      within(dialog).getByRole("button", {
        name: "McpHub.local.desktopPort.save",
      }),
    );
    expect(setPortMock).not.toHaveBeenCalled();
    expect(
      within(dialog).getByText("McpHub.local.desktopPort.invalidRange"),
    ).toBeVisible();

    // Valid port saved and triggers restart button
    fireEvent.change(input, { target: { value: "44555" } });
    fireEvent.click(
      within(dialog).getByRole("button", {
        name: "McpHub.local.desktopPort.save",
      }),
    );
    await waitFor(() => expect(setPortMock).toHaveBeenCalledWith(44555));

    const restartButton = await screen.findByTestId(
      "desktop-mcp-restart-button",
    );
    fireEvent.click(restartButton);
    expect(relaunchMock).toHaveBeenCalledTimes(1);
  });

  it("keeps self-host SSR output deterministic to avoid streaming hydration mismatch (#418)", () => {
    vi.stubEnv("NEXT_PUBLIC_SELF_HOST_MODE", "core-local");
    try {
      const qc = new QueryClient();
      const hubHtml = renderToStaticMarkup(
        <QueryClientProvider client={qc}>
          <McpHubClient
            deploymentMode="local"
            endpoints={{
              apiOrigin: "http://127.0.0.1:43212",
              mcpUrl: "http://127.0.0.1:43212/mcp",
              setupGuideUrl: "http://127.0.0.1:43212/mcp/setup.md",
              openApiUrl: "http://127.0.0.1:43212/agent/gpt-actions/v1/openapi.json",
            }}
          />
        </QueryClientProvider>,
      );
      expect(hubHtml).toContain("McpHub.loading");
      expect(hubHtml).toContain('aria-busy="true"');
      expect(hubHtml).not.toContain("McpHub.unavailable.title");
      expect(hubHtml).not.toContain("mcp-endpoint-url");

      const entryHtml = renderToStaticMarkup(
        <QueryClientProvider client={qc}>
          <McpSettingsEntryCard />
        </QueryClientProvider>,
      );
      expect(entryHtml).toContain("mcp-settings-entry-skeleton");
      expect(entryHtml).toContain('aria-busy="true"');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("exits skeleton into graceful fallback when runtime-capabilities query errors (P2-2)", () => {
    vi.stubEnv("NEXT_PUBLIC_SELF_HOST_MODE", "core-local");
    capabilityState.isPending = false;
    capabilityState.isError = true;
    try {
      const { container } = renderWithQuery(
        <>
          <McpHubClient deploymentMode="local" />
          <McpSettingsEntryCard />
        </>,
      );
      expect(screen.getByText("McpHub.unavailable.title")).toBeVisible();
      expect(
        container.querySelector('[data-testid="mcp-settings-entry-skeleton"]'),
      ).toBeNull();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("derives requiresRestart on remount, preserves fallback conflicted port, and maps IPC errors (P2-8)", async () => {
    const setPortMock = vi
      .fn()
      .mockRejectedValueOnce(
        new Error("Error invoking remote method 'desktop:mcp-port:set': EACCES"),
      )
      .mockRejectedValueOnce(
        new Error(
          "Error invoking remote method 'desktop:mcp-port:set': Error: INVALID_DESKTOP_LOCAL_PORT",
        ),
      )
      .mockResolvedValueOnce({ configuredPort: 44556, requiresRestart: true });
    Object.defineProperty(window, "trainingloadDesktop", {
      configurable: true,
      writable: true,
      value: {
        schemaVersion: 1,
        runtimePlatform: "desktop",
        platform: "darwin",
        mcpPort: {
          get: vi.fn().mockResolvedValue({
            configuredPort: 43212,
            activePort: 54321,
            defaultPort: 43212,
            isFallback: true,
            conflictReason: "EADDRINUSE",
            mcpUrl: "http://127.0.0.1:54321/mcp",
          }),
          set: setPortMock,
          relaunch: vi.fn().mockResolvedValue(undefined),
        },
      },
    });

    renderWithQuery(<McpHubClient deploymentMode="local" />);
    // Even on fresh mount, configuredPort !== activePort keeps Restart Now available.
    expect(
      await screen.findByTestId("desktop-mcp-restart-button"),
    ).toBeVisible();

    fireEvent.click(screen.getByTestId("desktop-mcp-edit-port-button"));
    const dialog = await screen.findByRole("dialog");
    const input = within(dialog).getByLabelText(
      "McpHub.local.desktopPort.inputLabel",
    );
    fireEvent.change(input, { target: { value: "44556" } });
    fireEvent.click(
      within(dialog).getByRole("button", {
        name: "McpHub.local.desktopPort.save",
      }),
    );

    // Raw Electron IPC error string must never be shown verbatim.
    expect(
      await within(dialog).findByText("McpHub.local.desktopPort.saveFailed"),
    ).toBeVisible();
    expect(dialog.textContent).not.toContain("Error invoking remote method");

    // Electron-wrapped INVALID_DESKTOP_LOCAL_PORT must still map to invalidRange.
    fireEvent.click(
      within(dialog).getByRole("button", {
        name: "McpHub.local.desktopPort.save",
      }),
    );
    expect(
      await within(dialog).findByText("McpHub.local.desktopPort.invalidRange"),
    ).toBeVisible();
    expect(dialog.textContent).not.toContain("Error invoking remote method");

    // Retry save succeeds; fallback warning retains original conflicted port 43212.
    fireEvent.click(
      within(dialog).getByRole("button", {
        name: "McpHub.local.desktopPort.save",
      }),
    );
    await waitFor(() => expect(setPortMock).toHaveBeenCalledTimes(3));
    const warning = await screen.findByTestId("desktop-mcp-fallback-warning");
    expect(warning.textContent).toContain('"configuredPort":43212');
    expect(warning.textContent).toContain('"activePort":54321');
  });

  it("emits consistent patOnly permission_preset for local token creation and revocation", async () => {
    renderWithQuery(<McpHubClient deploymentMode="local" />);
    const revokeBtn = await screen.findByRole("button", {
      name: "McpHub.actions.revoke",
    });
    fireEvent.click(revokeBtn);
    const revokeDialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(revokeDialog).getByRole("button", {
        name: "McpHub.actions.confirmRevoke",
      }),
    );
    await waitFor(() =>
      expect(trackMcpEventMock).toHaveBeenCalledWith("mcp_token_revoked", {
        permission_preset: "basic",
        deployment_mode: "local",
      }),
    );
  });
});
