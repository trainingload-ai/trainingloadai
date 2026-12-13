import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { hydrateRoot } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import messages from "../../../../../../../packages/messages/client-core/zh.json";
import { AiCoachClientLoader } from "./ai-coach-client-loader";

const refetch = vi.fn();
let deployment: "managed" | "self-host" = "managed";
let runtimeOverride: {
  data?: {
    deployment?: "managed" | "self-host";
    capabilities: {
      ai: {
        name: "ai";
        required: boolean;
        state: "enabled" | "disabled" | "not_configured" | "misconfigured";
        provider: string;
        code: string;
        issues: string[];
      };
    };
  };
  isPending?: boolean;
  isError?: boolean;
  isFetching?: boolean;
} | null = null;
const runtime = {
  data: {
    capabilities: {
      ai: {
        name: "ai" as const,
        required: false,
        state: "not_configured" as const,
        provider: "none",
        code: "SELF_HOST_CAPABILITY_NOT_CONFIGURED",
        issues: [],
      },
    },
  },
  isPending: false,
  isError: false,
  isFetching: false,
  refetch,
};

vi.mock("next/dynamic", () => ({
  default: () => () => <div>AI coach</div>,
}));

vi.mock("@/api/runtime-capabilities", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/api/runtime-capabilities")>();
  return {
    ...actual,
    useRuntimeCapabilities: () =>
      runtimeOverride
        ? { ...runtime, ...runtimeOverride, refetch }
        : {
            ...runtime,
            data: { ...runtime.data, deployment },
          },
  };
});

afterEach(() => {
  cleanup();
  refetch.mockClear();
  deployment = "managed";
  runtimeOverride = null;
  delete process.env.NEXT_PUBLIC_SELF_HOST_MODE;
});

function view() {
  return (
    <NextIntlClientProvider locale="zh" messages={messages}>
      <AiCoachClientLoader />
    </NextIntlClientProvider>
  );
}

describe("AiCoachClientLoader", () => {
  it("uses the coach inline status style without exposing internal codes", () => {
    render(view());

    const status = screen.getByRole("status");
    expect(status.className).toContain("bg-card");
    expect(screen.getByText("模型暂时无法响应")).toBeVisible();
    expect(
      screen.getByText("教练服务暂时不可用，或服务端返回了异常。"),
    ).toBeVisible();
    expect(
      screen.queryByText("SELF_HOST_CAPABILITY_NOT_CONFIGURED"),
    ).toBeNull();
  });

  it("rechecks runtime capabilities from the recovery action", () => {
    render(view());

    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    expect(refetch).toHaveBeenCalledOnce();
  });

  it("keeps self-host configuration guidance deployment-specific", () => {
    deployment = "self-host";
    render(view());

    expect(screen.getByRole("heading", { name: "智能教练暂不可用" })).toBeVisible();
    expect(
      screen.getByText("请检查实例的 AI 配置或当前账户权限。"),
    ).toBeVisible();
  });

  it("renders a loading skeleton without reporting model failure while self-host capabilities are pending (UI01)", () => {
    process.env.NEXT_PUBLIC_SELF_HOST_MODE = "core-local";
    runtimeOverride = {
      data: undefined,
      isPending: true,
      isError: false,
      isFetching: true,
    };

    const { rerender } = render(view());

    expect(screen.queryByText("模型暂时无法响应")).toBeNull();
    expect(screen.queryByText("智能教练暂不可用")).toBeNull();
    expect(screen.queryByText("AI coach")).toBeNull();

    // Once capabilities resolve as enabled, AI coach mounts.
    runtimeOverride = {
      data: {
        deployment: "self-host",
        capabilities: {
          ai: {
            name: "ai",
            required: false,
            state: "enabled",
            provider: "openai",
            code: "OK",
            issues: [],
          },
        },
      },
      isPending: false,
      isError: false,
      isFetching: false,
    };
    rerender(view());

    expect(screen.getByText("AI coach")).toBeVisible();
  });

  it("shows server error with retry when self-host capabilities fetch fails (UI01)", () => {
    process.env.NEXT_PUBLIC_SELF_HOST_MODE = "core-local";
    runtimeOverride = {
      data: undefined,
      isPending: false,
      isError: true,
      isFetching: false,
    };

    render(view());

    expect(screen.getByText("模型暂时无法响应")).toBeVisible();
    expect(screen.queryByText("AI coach")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    expect(refetch).toHaveBeenCalledOnce();
  });

  it("hydrates without React #418 when PersonalFocusSync resolves runtime capabilities before ai-coach streams", async () => {
    // SSR saw pending runtime capabilities -> skeleton
    runtimeOverride = {
      data: undefined,
      isPending: true,
      isError: false,
      isFetching: true,
    };
    const ssrHtml = renderToString(view());
    expect(ssrHtml).not.toContain("AI coach");

    // Client QueryClient already has resolved capabilities before hydration begins
    runtimeOverride = {
      data: {
        deployment: "managed",
        capabilities: {
          ai: {
            name: "ai",
            required: false,
            state: "enabled",
            provider: "openai",
            code: "OK",
            issues: [],
          },
        },
      },
      isPending: false,
      isError: false,
      isFetching: false,
    };

    const container = document.createElement("div");
    container.innerHTML = ssrHtml;
    document.body.appendChild(container);
    const recoverableErrors: unknown[] = [];
    let root: ReturnType<typeof hydrateRoot> | null = null;
    try {
      await act(async () => {
        root = hydrateRoot(container, view(), {
          onRecoverableError: (error) => {
            recoverableErrors.push(error);
          },
        });
      });
      expect(recoverableErrors).toEqual([]);
      expect(container.textContent).toContain("AI coach");
    } finally {
      await act(async () => {
        root?.unmount();
      });
      container.remove();
    }
  });

  it("preloads coach-client chunk in parallel while runtime capabilities are pending and skips preload when disabled", () => {
    const preloadChunk = vi.fn(() => Promise.resolve());

    // While capabilities are pending, preload starts immediately instead of waiting serially.
    runtimeOverride = {
      data: undefined,
      isPending: true,
      isError: false,
      isFetching: true,
    };
    const { rerender } = render(
      <NextIntlClientProvider locale="zh" messages={messages}>
        <AiCoachClientLoader preloadChunk={preloadChunk} />
      </NextIntlClientProvider>,
    );
    expect(preloadChunk).toHaveBeenCalledTimes(1);

    // When AI capability is confirmed disabled, do not preload the coach chunk.
    preloadChunk.mockClear();
    runtimeOverride = null;
    rerender(
      <NextIntlClientProvider locale="zh" messages={messages}>
        <AiCoachClientLoader preloadChunk={preloadChunk} />
      </NextIntlClientProvider>,
    );
    expect(preloadChunk).not.toHaveBeenCalled();
  });

  it("renders immediately after hydration without React #418 when RSC provides initialRuntimeCapabilities", async () => {
    const preloadChunk = vi.fn(() => Promise.resolve());
    const initialRuntimeCapabilities = {
      schemaVersion: 1 as const,
      deployment: "managed" as const,
      mode: "managed" as const,
      ready: true,
      startupErrors: [],
      startupWarnings: [],
      map: {
        provider: "none" as const,
        styleUrl: null,
        tileUrl: null,
        attribution: null,
        maxZoom: 18,
        publicToken: null,
        tilePolicy: { browserOnly: false, bulkDownloadAllowed: false as const },
      },
      authenticationMethods: {
        emailPassword: true,
        registration: { enabled: true, requiresEmailVerification: false },
        emailVerification: false,
        passwordReset: false,
        social: {},
      },
      capabilities: {
        ai: {
          name: "ai" as const,
          required: false,
          state: "enabled" as const,
          provider: "openai",
          code: "OK",
          issues: [],
        },
      },
    } as any;

    runtimeOverride = {
      data: undefined,
      isPending: true,
      isError: false,
      isFetching: true,
    };

    const element = (
      <NextIntlClientProvider locale="zh" messages={messages}>
        <AiCoachClientLoader
          initialRuntimeCapabilities={initialRuntimeCapabilities}
          preloadChunk={preloadChunk}
        />
      </NextIntlClientProvider>
    );

    const ssrHtml = renderToString(element);
    expect(ssrHtml).not.toContain("AI coach");

    const container = document.createElement("div");
    container.innerHTML = ssrHtml;
    document.body.appendChild(container);
    const recoverableErrors: unknown[] = [];
    let root: ReturnType<typeof hydrateRoot> | null = null;
    try {
      await act(async () => {
        root = hydrateRoot(container, element, {
          onRecoverableError: (error) => {
            recoverableErrors.push(error);
          },
        });
      });
      expect(recoverableErrors).toEqual([]);
      expect(container.textContent).toContain("AI coach");
      expect(preloadChunk).toHaveBeenCalled();
    } finally {
      await act(async () => {
        root?.unmount();
      });
      container.remove();
    }
  });
});
