import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OnboardingAiConsentActions } from "./onboarding-ai-consent-actions";

const originalWidth = window.innerWidth;
afterEach(() => {
  cleanup();
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    value: originalWidth,
  });
});

function renderActions({
  width = 1440,
  legacyMessages = false,
  busy = false,
  acceptDisabled = false,
} = {}) {
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    value: width,
  });
  const onError = vi.fn();
  const callbacks = { onAccept: vi.fn(), onBack: vi.fn(), onDecline: vi.fn() };
  render(
    <NextIntlClientProvider
      locale="zh"
      timeZone="Asia/Shanghai"
      messages={{
        AiDataConsent: {
          decline: "暂不启用",
          accept: "同意并启用 AI",
          ...(!legacyMessages ? { acceptShort: "同意" } : {}),
        },
      }}
      onError={onError}
    >
      <OnboardingAiConsentActions
        backLabel="返回"
        busy={busy}
        acceptDisabled={acceptDisabled}
        {...callbacks}
      />
    </NextIntlClientProvider>,
  );
  return { onError, ...callbacks };
}

describe("onboarding AI consent actions", () => {
  it("places desktop back first, with decline and agree adjacent", () => {
    renderActions();
    expect(
      screen.getAllByRole("button").map((button) => button.textContent),
    ).toEqual(["返回", "暂不启用", "同意"]);
    expect(screen.getByRole("button", { name: "暂不启用" }).parentElement).toBe(
      screen.getByRole("button", { name: "同意" }).parentElement,
    );
  });

  it("keeps mobile decline above back and agree in reading and focus order", () => {
    const callbacks = renderActions({ width: 375 });
    expect(
      screen.getAllByRole("button").map((button) => button.textContent),
    ).toEqual(["暂不启用", "返回", "同意"]);
    expect(callbacks.onAccept).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "返回" }));
    expect(callbacks.onBack).toHaveBeenCalledOnce();
    expect(callbacks.onDecline).not.toHaveBeenCalled();
  });

  it("supports an older mounted message provider without a missing-message error", () => {
    const { onError } = renderActions({ legacyMessages: true });
    expect(onError).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "同意并启用 AI" })).toBeEnabled();
  });

  it("keeps all actions disabled while saving", () => {
    renderActions({ busy: true });
    screen
      .getAllByRole("button")
      .forEach((button) => expect(button).toBeDisabled());
  });

  it("only disables agree when consent is unavailable", () => {
    const { onDecline } = renderActions({ acceptDisabled: true });
    expect(
      screen.getByRole("button", { name: "同意" }),
    ).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "暂不启用" }));
    expect(onDecline).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "返回" })).toBeEnabled();
  });
});
