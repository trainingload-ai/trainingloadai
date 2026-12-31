import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  OAUTH_POPUP_BROADCAST_CHANNEL,
  OAUTH_POPUP_MESSAGE_TYPE,
  buildOAuthPopupReturnUrl,
  notifyOAuthPopupCompletion,
  openCenteredOAuthPopup,
  shouldUseOAuthPopup,
  subscribeOAuthPopupCompletion,
  watchOAuthPopupClosed,
} from "./oauth-popup";

class FakeBroadcastChannel {
  static instances = new Set<FakeBroadcastChannel>();
  readonly name: string;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  closed = false;

  constructor(name: string) {
    this.name = name;
    FakeBroadcastChannel.instances.add(this);
  }

  postMessage(data: unknown) {
    for (const peer of FakeBroadcastChannel.instances) {
      if (peer !== this && !peer.closed && peer.name === this.name) {
        peer.onmessage?.({ data });
      }
    }
  }

  close() {
    this.closed = true;
    FakeBroadcastChannel.instances.delete(this);
  }
}

describe("oauth-popup", () => {
  const originalBroadcastChannel = globalThis.BroadcastChannel;

  beforeEach(() => {
    FakeBroadcastChannel.instances.clear();
    globalThis.BroadcastChannel =
      FakeBroadcastChannel as unknown as typeof BroadcastChannel;
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      value: 1280,
    });
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      value: 800,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    FakeBroadcastChannel.instances.clear();
    globalThis.BroadcastChannel = originalBroadcastChannel;
  });

  it("builds same-origin popup completion returnUrl for desktop providers", () => {
    const url = new URL(
      buildOAuthPopupReturnUrl("zh", "strava", {
        source: "onboarding",
        useBetterAuthProviderParam: true,
      }),
    );
    expect(url.origin).toBe(window.location.origin);
    expect(url.pathname).toBe("/zh/oauth/popup-complete");
    expect(url.searchParams.get("provider")).toBe("strava");
    expect(url.searchParams.get("source")).toBe("onboarding");
    expect(
      url.searchParams.get("trainingload_third_party_oauth_provider"),
    ).toBe("strava");
  });

  it("opens a centered popup window and returns null when blocked", () => {
    const fakePopup = { focus: vi.fn(), closed: false } as unknown as Window;
    const openSpy = vi.spyOn(window, "open").mockReturnValueOnce(fakePopup);

    const popup = openCenteredOAuthPopup(600, 740);
    expect(popup).toBe(fakePopup);
    expect(openSpy).toHaveBeenCalledWith(
      "about:blank",
      "trainingload-oauth-popup",
      expect.stringContaining("width=600,height=740"),
    );

    openSpy.mockReturnValueOnce(null);
    expect(openCenteredOAuthPopup()).toBeNull();
  });

  it("disables popup on narrow mobile viewports", () => {
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      value: 390,
    });
    expect(shouldUseOAuthPopup()).toBe(false);
  });

  it("delivers completion via postMessage and BroadcastChannel once (deduped) and rejects foreign origins", () => {
    const received: unknown[] = [];
    const unsubscribe = subscribeOAuthPopupCompletion((msg) =>
      received.push(msg),
    );

    // Foreign origin postMessage must be ignored
    window.dispatchEvent(
      new MessageEvent("message", {
        origin: "https://evil.example",
        data: {
          type: OAUTH_POPUP_MESSAGE_TYPE,
          provider: "strava",
          status: "connected",
          eventId: "foreign-1",
        },
      }),
    );
    expect(received).toHaveLength(0);

    // Simulate twin delivery (same-origin postMessage + BroadcastChannel with same eventId)
    const fakeOpener = {
      closed: false,
      postMessage: vi.fn((data: unknown, origin: string) => {
        window.dispatchEvent(new MessageEvent("message", { origin, data }));
      }),
    };
    Object.defineProperty(window, "opener", {
      configurable: true,
      value: fakeOpener,
    });

    notifyOAuthPopupCompletion({
      provider: "strava",
      status: "connected",
      source: "onboarding",
      eventId: "evt-strava-1",
    });

    expect(fakeOpener.postMessage).toHaveBeenCalledTimes(1);
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      type: OAUTH_POPUP_MESSAGE_TYPE,
      provider: "strava",
      status: "connected",
      source: "onboarding",
    });

    // COOP scenario: window.opener is null -> BroadcastChannel still delivers!
    Object.defineProperty(window, "opener", {
      configurable: true,
      value: null,
    });
    const sender = new FakeBroadcastChannel(OAUTH_POPUP_BROADCAST_CHANNEL);
    sender.postMessage({
      type: OAUTH_POPUP_MESSAGE_TYPE,
      provider: "wahoo",
      status: "connected",
      source: "onboarding",
      eventId: "evt-wahoo-2",
    });
    sender.close();

    expect(received).toHaveLength(2);
    expect(received[1]).toMatchObject({
      provider: "wahoo",
      status: "connected",
    });

    unsubscribe();
  });

  it("invokes onClosed when the user manually closes the popup", () => {
    vi.useFakeTimers();
    const fakePopup = { closed: false } as unknown as Window;
    const onClosed = vi.fn();
    const stop = watchOAuthPopupClosed(fakePopup, onClosed, 200);

    vi.advanceTimersByTime(400);
    expect(onClosed).not.toHaveBeenCalled();

    Object.defineProperty(fakePopup, "closed", {
      configurable: true,
      value: true,
    });
    vi.advanceTimersByTime(200);
    expect(onClosed).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(600);
    expect(onClosed).toHaveBeenCalledTimes(1);
    stop();
  });

  it("returns null from openCenteredOAuthPopup when returned handle is already closed", () => {
    const blockedPopup = { focus: vi.fn(), closed: true } as unknown as Window;
    vi.spyOn(window, "open").mockReturnValueOnce(blockedPopup);
    expect(openCenteredOAuthPopup()).toBeNull();
    expect(blockedPopup.focus).not.toHaveBeenCalled();
  });

  it("disables popup in PWA standalone/fullscreen, iOS standalone, in-app WebViews, and large touch-only tablets", () => {
    const mockMatchMedia = (matchesMap: Record<string, boolean>) => {
      vi.spyOn(window, "matchMedia").mockImplementation(
        (query: string) =>
          ({
            matches: Boolean(matchesMap[query]),
            media: query,
            onchange: null,
            addListener: vi.fn(),
            removeListener: vi.fn(),
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
            dispatchEvent: vi.fn(),
          }) as unknown as MediaQueryList,
      );
    };

    // Desktop default -> true
    mockMatchMedia({});
    expect(shouldUseOAuthPopup()).toBe(true);

    // PWA standalone -> false
    mockMatchMedia({ "(display-mode: standalone)": true });
    expect(shouldUseOAuthPopup()).toBe(false);

    // PWA fullscreen -> false
    mockMatchMedia({ "(display-mode: fullscreen)": true });
    expect(shouldUseOAuthPopup()).toBe(false);

    // Large iPad landscape (>= 1024px) with (hover: none) and (pointer: coarse) -> false
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      value: 1366,
    });
    mockMatchMedia({ "(hover: none) and (pointer: coarse)": true });
    expect(shouldUseOAuthPopup()).toBe(false);

    // iOS Safari navigator.standalone === true -> false
    mockMatchMedia({});
    Object.defineProperty(navigator, "standalone", {
      configurable: true,
      value: true,
    });
    expect(shouldUseOAuthPopup()).toBe(false);
    Object.defineProperty(navigator, "standalone", {
      configurable: true,
      value: false,
    });

    // In-app WebView (WeChat / Instagram / Android wv) -> false
    const originalUA = navigator.userAgent;
    for (const ua of [
      "Mozilla/5.0 MicroMessenger/8.0",
      "Mozilla/5.0 (Linux; Android 14; wv)",
      "Mozilla/5.0 FBAN/FBIOS",
      "Mozilla/5.0 Instagram 300.0",
      "Mozilla/5.0 Line/14.0",
    ]) {
      Object.defineProperty(navigator, "userAgent", {
        configurable: true,
        value: ua,
      });
      expect(shouldUseOAuthPopup()).toBe(false);
    }
    Object.defineProperty(navigator, "userAgent", {
      configurable: true,
      value: originalUA,
    });
  });

  it("filters popup completion messages by string or array expectedSource (accepting onboarding & account-fallback while ignoring account)", () => {
    const received: unknown[] = [];
    const unsubscribe = subscribeOAuthPopupCompletion(
      (msg) => received.push(msg),
      { expectedSource: ["onboarding", "account-fallback"] },
    );

    const sender = new FakeBroadcastChannel(OAUTH_POPUP_BROADCAST_CHANNEL);
    sender.postMessage({
      type: OAUTH_POPUP_MESSAGE_TYPE,
      provider: "strava",
      status: "connected",
      source: "account",
      eventId: "evt-other-tab",
    });
    sender.postMessage({
      type: OAUTH_POPUP_MESSAGE_TYPE,
      provider: "strava",
      status: "connected",
      source: "onboarding",
      eventId: "evt-onboarding-tab",
    });
    sender.postMessage({
      type: OAUTH_POPUP_MESSAGE_TYPE,
      provider: "suunto",
      status: "error",
      reason: "oauth_failed",
      source: "account-fallback",
      eventId: "evt-account-fallback",
    });
    sender.close();

    expect(received).toHaveLength(2);
    expect(received[0]).toMatchObject({
      eventId: "evt-onboarding-tab",
      source: "onboarding",
    });
    expect(received[1]).toMatchObject({
      eventId: "evt-account-fallback",
      source: "account-fallback",
    });
    unsubscribe();
  });
});
