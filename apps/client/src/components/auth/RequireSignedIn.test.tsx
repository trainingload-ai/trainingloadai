import {
  QueryClient,
  QueryClientProvider,
  useQueryClient,
} from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import QueryProvider, { getActiveQueryClient } from "@/providers/QueryProvider";
import { clearUserBrowserState } from "@/lib/clear-user-browser-state";
import { RequireSignedIn } from "./RequireSignedIn";
import { ServerSessionProvider } from "./ServerSessionProvider";

const mocks = vi.hoisted(() => ({
  useSession: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
  usePublicDemo: vi.fn(),
  clearUserBrowserStateSpy: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  authClient: {
    useSession: () => mocks.useSession(),
  },
}));

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace, refresh: mocks.refresh }),
}));

vi.mock("@/lib/clear-user-browser-state", async () => {
  const actual = await vi.importActual<
    typeof import("@/lib/clear-user-browser-state")
  >("@/lib/clear-user-browser-state");
  return {
    ...actual,
    clearUserBrowserState: (...args: Parameters<typeof actual.clearUserBrowserState>) => {
      mocks.clearUserBrowserStateSpy(...args);
      return actual.clearUserBrowserState(...args);
    },
  };
});

vi.mock("@/public-demo/public-demo-provider", () => ({
  usePublicDemo: () => mocks.usePublicDemo(),
}));

vi.mock("@deployment/managed-ui", () => ({
  useGuestAccessText: () => (key: string) => key,
}));

function renderWithQueryClient(
  ui: React.ReactElement,
  queryClient = new QueryClient(),
) {
  return {
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>,
    ),
  };
}

function AccountCacheProbe({ queryKey }: { queryKey: readonly string[] }) {
  const queryClient = useQueryClient();
  const cached = queryClient.getQueryData<{ owner: string }>(queryKey);
  return <div data-testid="cached-owner">{cached?.owner ?? "empty"}</div>;
}

describe("RequireSignedIn", () => {
  beforeEach(() => {
    mocks.replace.mockReset();
    mocks.refresh.mockReset();
    mocks.clearUserBrowserStateSpy.mockReset();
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

    renderWithQueryClient(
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

  it("redirects, clears TanStack Query cache, and prevents Account B from reading Account A cached queries", async () => {
    const sharedQueryClient = new QueryClient({
      defaultOptions: {
        queries: { staleTime: 600_000 },
      },
    });
    const cacheKey = ["athlete-profile-summary"] as const;
    sharedQueryClient.setQueryData(cacheKey, { owner: "account-A" });
    const cancelSpy = vi.spyOn(sharedQueryClient, "cancelQueries");

    mocks.useSession.mockReturnValue({
      data: {
        user: {
          id: "account-A",
          name: "Athlete A",
          email: "a@example.com",
          image: null,
          emailVerified: true,
        },
      },
      isPending: false,
      error: null,
    });

    const { rerender } = render(
      <QueryClientProvider client={sharedQueryClient}>
        <ServerSessionProvider
          initialSession={{
            user: {
              id: "account-A",
              name: "Athlete A",
              email: "a@example.com",
              image: null,
              emailVerified: true,
            },
          }}
        >
          <RequireSignedIn>
            <AccountCacheProbe queryKey={cacheKey} />
          </RequireSignedIn>
        </ServerSessionProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("cached-owner")).toHaveTextContent("account-A");

    // Account A's session expires -> RequireSignedIn unmounts shell before soft redirect
    mocks.useSession.mockReturnValue({
      data: null,
      isPending: false,
      error: null,
    });
    rerender(
      <QueryClientProvider client={sharedQueryClient}>
        <ServerSessionProvider initialSession={null}>
          <RequireSignedIn>
            <AccountCacheProbe queryKey={cacheKey} />
          </RequireSignedIn>
        </ServerSessionProvider>
      </QueryClientProvider>,
    );

    expect(screen.queryByTestId("cached-owner")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toBeInTheDocument();
    await waitFor(() => {
      expect(cancelSpy).toHaveBeenCalled();
      expect(sharedQueryClient.getQueryData(cacheKey)).toBeUndefined();
      expect(mocks.clearUserBrowserStateSpy).toHaveBeenCalledTimes(1);
      expect(mocks.refresh).toHaveBeenCalledTimes(1);
      expect(mocks.replace).toHaveBeenCalledWith(
        expect.stringMatching(/^\/login\?callbackURL=/),
      );
    });

    // Account B signs in on the same SPA QueryClient -> must never see Account A's stale cache
    mocks.useSession.mockReturnValue({
      data: {
        user: {
          id: "account-B",
          name: "Athlete B",
          email: "b@example.com",
          image: null,
          emailVerified: true,
        },
      },
      isPending: false,
      error: null,
    });
    rerender(
      <QueryClientProvider client={sharedQueryClient}>
        <ServerSessionProvider
          initialSession={{
            user: {
              id: "account-B",
              name: "Athlete B",
              email: "b@example.com",
              image: null,
              emailVerified: true,
            },
          }}
        >
          <RequireSignedIn>
            <AccountCacheProbe queryKey={cacheKey} />
          </RequireSignedIn>
        </ServerSessionProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("cached-owner")).toHaveTextContent("empty");
  });

  it("clears QueryProvider's QueryClient whenever clearUserBrowserState runs and unregisters on unmount", () => {
    mocks.useSession.mockReturnValue({
      data: {
        user: {
          id: "account-A",
          name: "Athlete A",
          email: "a@example.com",
          image: null,
          emailVerified: true,
        },
      },
      isPending: false,
      error: null,
    });

    const { unmount } = render(
      <QueryProvider>
        <ServerSessionProvider initialSession={null}>
          <RequireSignedIn>
            <main>Protected Content</main>
          </RequireSignedIn>
        </ServerSessionProvider>
      </QueryProvider>,
    );

    const activeClient = getActiveQueryClient();
    expect(activeClient).not.toBeNull();
    activeClient!.setQueryData(["session-sensitive"], { owner: "account-A" });
    expect(activeClient!.getQueryData(["session-sensitive"])).toEqual({
      owner: "account-A",
    });

    clearUserBrowserState();
    expect(activeClient!.getQueryData(["session-sensitive"])).toBeUndefined();

    // After QueryProvider unmounts, its resetter is unregistered cleanly.
    unmount();
    activeClient!.setQueryData(["after-unmount"], { retained: true });
    clearUserBrowserState();
    expect(activeClient!.getQueryData(["after-unmount"])).toEqual({
      retained: true,
    });
  });

  it("shows loading spinner on client fallback when no initialSession is present", () => {
    mocks.useSession.mockReturnValue({
      data: null,
      isPending: true,
      error: null,
    });

    renderWithQueryClient(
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

    renderWithQueryClient(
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
