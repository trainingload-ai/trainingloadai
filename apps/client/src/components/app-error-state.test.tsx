import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const captureExceptionMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/analytics", () => ({
  captureException: captureExceptionMock,
}));

import messages from "../../../../packages/messages/client-core/zh.json";
import { AppErrorState } from "./app-error-state";
import MainError from "@/app/[locale]/(main)/error";
import {
  clearLastApiRequestIdForTest,
  setLastApiRequestId,
} from "@/lib/request-id";

vi.mock("@/i18n/navigation", () => ({
  Link: ({
    href,
    children,
    className,
  }: {
    href: string;
    children: React.ReactNode;
    className?: string;
  }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
  useRouter: () => ({ back: vi.fn() }),
}));

beforeEach(() => {
  captureExceptionMock.mockReset();
  clearLastApiRequestIdForTest();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function view(kind: "server-error" | "not-found") {
  return (
    <NextIntlClientProvider locale="zh" messages={messages}>
      <AppErrorState kind={kind} onRetry={() => undefined} />
    </NextIntlClientProvider>
  );
}

describe("AppErrorState", () => {
  it("uses compact sm buttons on the recovery-mode page", () => {
    render(view("server-error"));

    const retry = screen.getByRole("button", { name: "重试" });
    const overview = screen.getByRole("link", { name: "回到概览" });

    expect(retry.className).toMatch(/\bh-8\b/);
    expect(retry.className).not.toMatch(/\bh-11\b/);
    expect(overview.className).toMatch(/\bh-8\b/);
    expect(overview.className).toMatch(/\bbg-secondary\b/);
    expect(screen.getByText("500 / 恢复模式")).toBeInTheDocument();
  });

  it("keeps the same compact size on the not-found page", () => {
    render(view("not-found"));

    const primary = screen.getByRole("link", { name: "回到概览" });
    const secondary = screen.getByRole("button", { name: "返回上一页" });

    expect(primary.className).toMatch(/\bh-8\b/);
    expect(secondary.className).toMatch(/\bh-8\b/);
  });

  it("renders requestId with a copy control and falls back to digest when absent", async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    const { rerender } = render(
      <NextIntlClientProvider locale="zh" messages={messages}>
        <AppErrorState
          kind="server-error"
          requestId="req-ui-copy-01"
          digest="digest-abc"
          onRetry={() => undefined}
        />
      </NextIntlClientProvider>,
    );

    expect(screen.getByText("请求 ID")).toBeInTheDocument();
    expect(screen.getByText("req-ui-copy-01")).toBeInTheDocument();
    expect(screen.getByText("digest-abc")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "复制" }));
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith("req-ui-copy-01"),
    );

    rerender(
      <NextIntlClientProvider locale="zh" messages={messages}>
        <AppErrorState
          kind="server-error"
          digest="digest-only-99"
          onRetry={() => undefined}
        />
      </NextIntlClientProvider>,
    );
    expect(screen.getByText("错误参考")).toBeInTheDocument();
    expect(screen.getByText("digest-only-99")).toBeInTheDocument();
  });

  it("captures exceptions with extracted requestId in MainError boundary and freezes requestId across rerenders", () => {
    setLastApiRequestId("req-boundary-77");
    const err = Object.assign(new Error("crash"), { digest: "dig-77" });

    const { rerender } = render(
      <NextIntlClientProvider locale="zh" messages={messages}>
        <MainError error={err} reset={() => undefined} />
      </NextIntlClientProvider>,
    );

    setLastApiRequestId("req-boundary-99");
    rerender(
      <NextIntlClientProvider locale="zh" messages={messages}>
        <MainError error={err} reset={() => undefined} />
      </NextIntlClientProvider>,
    );

    expect(captureExceptionMock).toHaveBeenCalledTimes(1);
    expect(captureExceptionMock).toHaveBeenCalledWith(err, {
      boundary: "main",
      digest: "dig-77",
      requestId: "req-boundary-77",
    });
    expect(screen.getByText("req-boundary-77")).toBeInTheDocument();
  });
});
