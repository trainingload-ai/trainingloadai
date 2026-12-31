// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const notifyMock = vi.fn();

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock("@/lib/oauth-popup", () => ({
  notifyOAuthPopupCompletion: (...args: unknown[]) => notifyMock(...args),
}));

import { OAuthPopupCompleteClient } from "./OAuthPopupCompleteClient";

describe("OAuthPopupCompleteClient", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(window, "close").mockImplementation(() => undefined);
  });

  it("fails closed to error when query params contain no explicit connected status", () => {
    window.history.replaceState(
      {},
      "",
      "/zh/oauth/popup-complete?provider=strava&source=onboarding",
    );

    render(<OAuthPopupCompleteClient />);

    expect(screen.getByText("v2.oauthPopup.errorTitle")).toBeInTheDocument();
    expect(notifyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "strava",
        status: "error",
        source: "onboarding",
      }),
    );
  });

  it("succeeds when explicit provider OAuth callback reports connected", () => {
    window.history.replaceState(
      {},
      "",
      "/zh/oauth/popup-complete?provider=intervals_icu&intervals_icu_oauth=connected&source=onboarding",
    );

    render(<OAuthPopupCompleteClient />);

    expect(screen.getByText("v2.oauthPopup.successTitle")).toBeInTheDocument();
    expect(notifyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "intervals_icu",
        status: "connected",
        source: "onboarding",
      }),
    );
  });

  it("succeeds when explicit status=connected without error param", () => {
    window.history.replaceState(
      {},
      "",
      "/en/oauth/popup-complete?provider=strava&status=connected&source=account",
    );

    render(<OAuthPopupCompleteClient />);

    expect(screen.getByText("v2.oauthPopup.successTitle")).toBeInTheDocument();
    expect(notifyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "strava",
        status: "connected",
        source: "account",
      }),
    );
  });

  it("reports error when status=connected is accompanied by error param", () => {
    window.history.replaceState(
      {},
      "",
      "/en/oauth/popup-complete?provider=strava&status=connected&error=access_denied&source=onboarding",
    );

    render(<OAuthPopupCompleteClient />);

    expect(screen.getByText("v2.oauthPopup.errorTitle")).toBeInTheDocument();
    expect(notifyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "strava",
        status: "error",
        reason: "access_denied",
      }),
    );
  });
});
