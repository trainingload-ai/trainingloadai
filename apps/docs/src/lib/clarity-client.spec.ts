import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  init: vi.fn(),
  consentV2: vi.fn(),
  setTag: vi.fn(),
  setAttribute: vi.fn(),
  stop: vi.fn(),
  addEventListener: vi.fn(),
  assign: vi.fn(),
}));

vi.mock("@microsoft/clarity", () => ({ default: mocks }));

describe("Clarity website integration", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    mocks.init.mockReset();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_CLARITY_PROJECT_ID", "test123");
    vi.stubEnv("NEXT_PUBLIC_SELF_HOST_MODE", "");
    vi.stubEnv("NEXT_PUBLIC_ANALYTICS_LOCAL_ENABLED", "false");
    vi.stubGlobal("window", {
      location: new URL("https://www.trainingload.ai/en/tools"),
      navigator: {},
    });
    vi.stubGlobal("document", {
      documentElement: { setAttribute: mocks.setAttribute },
      referrer: "",
      addEventListener: mocks.addEventListener,
    });
    Object.assign(window.location, { assign: mocks.assign });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("initializes once across concurrent calls and later page visits", async () => {
    const { initializeClarity } = await import("./clarity-client");

    await Promise.all([initializeClarity(), initializeClarity()]);
    window.location.pathname = "/zh";
    await initializeClarity();

    expect(mocks.init).toHaveBeenCalledExactlyOnceWith("test123");
    expect(mocks.setTag).toHaveBeenCalledExactlyOnceWith("app", "docs");
    expect(mocks.consentV2).toHaveBeenCalledExactlyOnceWith({
      ad_Storage: "denied",
      analytics_Storage: "denied",
    });
    expect(mocks.setAttribute).toHaveBeenCalledWith(
      "data-clarity-mask",
      "true",
    );
    expect(mocks.setAttribute.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.init.mock.invocationCallOrder[0],
    );
  });

  it.each(["", "   ", "project/id?secret=value"])(
    "does not initialize for an absent or invalid project ID: %j",
    async (projectId) => {
      vi.stubEnv("NEXT_PUBLIC_CLARITY_PROJECT_ID", projectId);
      const { initializeClarity } = await import("./clarity-client");

      await initializeClarity();

      expect(mocks.init).not.toHaveBeenCalled();
      expect(mocks.setAttribute).not.toHaveBeenCalled();
    },
  );

  it("does not initialize during server rendering or development", async () => {
    const { initializeClarity } = await import("./clarity-client");
    vi.stubEnv("NODE_ENV", "development");
    await initializeClarity();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubGlobal("window", undefined);
    await initializeClarity();

    expect(mocks.init).not.toHaveBeenCalled();
  });

  it("never enables Clarity for self-host, even with other telemetry enabled", async () => {
    vi.stubEnv("NEXT_PUBLIC_SELF_HOST_MODE", "self-host");
    vi.stubEnv("NEXT_PUBLIC_TELEMETRY_ENABLED", "true");
    const { initializeClarity } = await import("./clarity-client");

    await initializeClarity();

    expect(mocks.init).not.toHaveBeenCalled();
  });

  it.each(["localhost", "127.0.0.1", "192.168.1.2", "workstation.local"])(
    "suppresses local production traffic from %s unless explicitly enabled",
    async (hostname) => {
      window.location.hostname = hostname;
      const { initializeClarity } = await import("./clarity-client");

      await initializeClarity();
      expect(mocks.init).not.toHaveBeenCalled();

      vi.stubEnv("NEXT_PUBLIC_ANALYTICS_LOCAL_ENABLED", "true");
      await initializeClarity();
      expect(mocks.init).toHaveBeenCalledOnce();
    },
  );

  it.each([{ doNotTrack: "1" }, { globalPrivacyControl: true }])(
    "honors browser privacy preferences: %j",
    async (navigator) => {
      Object.assign(window.navigator, navigator);
      const { initializeClarity } = await import("./clarity-client");

      await initializeClarity();

      expect(mocks.init).not.toHaveBeenCalled();
    },
  );

  it("contains SDK failures and allows a later initialization attempt", async () => {
    mocks.init.mockImplementationOnce(() => {
      throw new Error("SDK unavailable");
    });
    const { initializeClarity } = await import("./clarity-client");

    await expect(initializeClarity()).resolves.toBeUndefined();
    await initializeClarity();

    expect(mocks.init).toHaveBeenCalledTimes(2);
    expect(mocks.setTag).toHaveBeenCalledOnce();
  });

  it.each([
    "/en/lactate-curve-calculator",
    "/workout-editor?w=private-workout",
    "/zh/max-heart-rate-calculator?age=42&measured=190",
    "/fit-file-viewer",
    "/zh/pricing?email=private@example.com",
    "/en#private",
  ])(
    "does not start on interactive tools or URLs with parameters: %s",
    async (path) => {
      Object.assign(window, {
        location: new URL(path, window.location.origin),
      });
      const { initializeClarity } = await import("./clarity-client");

      await initializeClarity();

      expect(mocks.init).not.toHaveBeenCalled();
    },
  );

  it("does not expose a tool share URL through the previous page referrer", async () => {
    Object.assign(document, {
      referrer: "https://www.trainingload.ai/workout-editor?w=private",
    });
    const { initializeClarity } = await import("./clarity-client");

    await initializeClarity();

    expect(mocks.init).not.toHaveBeenCalled();
  });

  it("stops before SPA navigation to a tool and stays stopped on return", async () => {
    Object.assign(window, { clarity: mocks.stop });
    const { initializeClarity, stopClarityBeforeNavigation } =
      await import("./clarity-client");
    await initializeClarity();

    stopClarityBeforeNavigation("/zh/lactate-curve-calculator");
    expect(mocks.stop).toHaveBeenCalledExactlyOnceWith("stop");
    window.location.pathname = "/zh";
    await initializeClarity();
    expect(mocks.init).toHaveBeenCalledOnce();
  });

  it("cancels pending SDK initialization if navigation leaves public content", async () => {
    const { initializeClarity, stopClarityBeforeNavigation } =
      await import("./clarity-client");
    const pending = initializeClarity();
    stopClarityBeforeNavigation("/workout-editor");
    await pending;

    expect(mocks.init).not.toHaveBeenCalled();
  });

  it("keeps recording across public-content SPA navigation", async () => {
    Object.assign(window, { clarity: mocks.stop });
    const { initializeClarity, stopClarityBeforeNavigation } =
      await import("./clarity-client");
    await initializeClarity();
    stopClarityBeforeNavigation("/features/power-curve");
    window.location.pathname = "/features/power-curve";
    await initializeClarity();

    expect(mocks.stop).not.toHaveBeenCalled();
    expect(mocks.init).toHaveBeenCalledOnce();
  });

  it("uses a new document when a tool link is clicked while the remote tag is pending", async () => {
    Object.assign(window, { clarity: mocks.stop });
    const { initializeClarity, isClarityDocumentNavigation } =
      await import("./clarity-client");
    await initializeClarity();
    const handler = mocks.addEventListener.mock.calls[0][1];
    const event = {
      button: 0,
      target: {
        closest: () => ({
          href: "https://www.trainingload.ai/workout-editor?w=private",
          hasAttribute: () => false,
          target: "",
        }),
      },
      preventDefault: vi.fn(),
    };

    handler(event);

    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(isClarityDocumentNavigation(event as unknown as Event)).toBe(true);
    expect(mocks.stop).toHaveBeenCalledWith("stop");
    expect(mocks.assign).toHaveBeenCalledExactlyOnceWith(
      "https://www.trainingload.ai/workout-editor?w=private",
    );
  });
});
