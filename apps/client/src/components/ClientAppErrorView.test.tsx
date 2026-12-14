import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mockPathname = vi.hoisted(() => ({ value: "/zh/missing" as string | null }));

vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname.value,
}));

vi.mock("next/link", () => ({
  default: ({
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
}));

import {
  ClientErrorView,
  ClientNotFoundView,
  resolveFallbackErrorLocale,
} from "./ClientAppErrorView";

afterEach(() => {
  cleanup();
  mockPathname.value = "/zh/missing";
});

describe("ClientAppErrorView", () => {
  it("resolves locale and home link from pathname with English fallback", () => {
    expect(resolveFallbackErrorLocale("/zh/calendar")).toEqual({
      locale: "zh",
      homeHref: "/zh",
    });
    expect(resolveFallbackErrorLocale("/pt-BR/activities")).toEqual({
      locale: "pt-BR",
      homeHref: "/pt-BR",
    });
    expect(resolveFallbackErrorLocale("/unknown/path")).toEqual({
      locale: "en",
      homeHref: "/",
    });
    expect(resolveFallbackErrorLocale(null)).toEqual({
      locale: "en",
      homeHref: "/",
    });
  });

  it("renders Chinese recovery copy without NextIntlClientProvider or MainAppShell", () => {
    const reset = vi.fn();
    mockPathname.value = "/zh/broken";

    render(
      <ClientErrorView
        error={Object.assign(new Error("boom"), { digest: "digest-231" })}
        reset={reset}
      />,
    );

    expect(screen.getByText("500 / 恢复模式")).toBeInTheDocument();
    expect(screen.getByText("digest-231")).toBeInTheDocument();

    const retry = screen.getByRole("button", { name: "重试" });
    fireEvent.click(retry);
    expect(reset).toHaveBeenCalledTimes(1);

    const overview = screen.getByRole("link", { name: "回到概览" });
    expect(overview).toHaveAttribute("href", "/zh");
  });

  it("renders English not-found copy when pathname has no supported locale", () => {
    mockPathname.value = "/unlocalized";

    render(<ClientNotFoundView />);

    expect(screen.getByText("404 / Page off course")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to overview" })).toHaveAttribute(
      "href",
      "/",
    );
    expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
  });
});
