import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RequireSignedIn } from "./RequireSignedIn";
import { ServerSessionProvider } from "./ServerSessionProvider";

const mocks = vi.hoisted(() => ({
  useSession: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
  usePublicDemo: vi.fn(),
  clearUserBrowserState: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  authClient: {
    useSession: () => mocks.useSession(),
  },
}));

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace, refresh: mocks.refresh }),
}));

vi.mock("@/lib/clear-user-browser-state", () => ({
  clearUserBrowserState: () => mocks.clearUserBrowserState(),
}));

vi.mock("@/public-demo/public-demo-provider", () => ({
  usePublicDemo: () => mocks.usePublicDemo(),
}));

vi.mock("@deployment/managed-ui", () => ({
  useGuestAccessText: () => (key: string) => key,
}));

describe("RequireSignedIn", () => {
  beforeEach(() => {
    mocks.replace.mockReset();
    mocks.refresh.mockReset();
    mocks.clearUserBrowserState.mockReset();
    mocks.usePublicDemo.mockReturnValue({
      active: false,
      loading: false,
      error: null,
      retry: vi.fn(),
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("renders children on first paint without spinner when SSR verified initialSession", () => {
    mocks.useSession.mockReturnValue({
      data: null,
      isPending: true,
      error: null,
    });

    render(
      <ServerSessionProvider
        initialSession={{
          user: {
            id: "user-1",
            name: "Athlete",
            email: "athlete@example.com",
            image: null,
            emailVerified: true,
          },
        }}
      >
        <RequireSignedIn>
          <main>SSR Home Content</main>
        </RequireSignedIn>
      </ServerSessionProvider>,
    );

    expect(screen.getByText("SSR Home Content")).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it("redirects and hides children when live client session expires after SSR", async () => {
    mocks.useSession.mockReturnValue({
      data: null,
      isPending: false,
      error: null,
    });

    render(
      <ServerSessionProvider
        initialSession={{
          user: {
            id: "user-1",
            name: "Athlete",
            email: "athlete@example.com",
            image: null,
            emailVerified: true,
          },
        }}
      >
        <RequireSignedIn>
          <main>SSR Home Content</main>
        </RequireSignedIn>
      </ServerSessionProvider>,
    );

    expect(screen.queryByText("SSR Home Content")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toBeInTheDocument();
    await waitFor(() => {
      expect(mocks.clearUserBrowserState).toHaveBeenCalledTimes(1);
      expect(mocks.refresh).toHaveBeenCalledTimes(1);
      expect(mocks.replace).toHaveBeenCalledWith(
        expect.stringMatching(/^\/login\?callbackURL=/),
      );
    });
  });

  it("shows loading spinner on client fallback when no initialSession is present", () => {
    mocks.useSession.mockReturnValue({
      data: null,
      isPending: true,
      error: null,
    });

    render(
      <ServerSessionProvider initialSession={null}>
        <RequireSignedIn>
          <main>SSR Home Content</main>
        </RequireSignedIn>
      </ServerSessionProvider>,
    );

    expect(screen.queryByText("SSR Home Content")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  it("renders children immediately in Public Demo mode when not loading", () => {
    mocks.useSession.mockReturnValue({
      data: null,
      isPending: true,
      error: null,
    });
    mocks.usePublicDemo.mockReturnValue({
      active: true,
      loading: false,
      error: null,
      retry: vi.fn(),
    });

    render(
      <ServerSessionProvider initialSession={null}>
        <RequireSignedIn>
          <main>Public Demo Content</main>
        </RequireSignedIn>
      </ServerSessionProvider>,
    );

    expect(screen.getByText("Public Demo Content")).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});
