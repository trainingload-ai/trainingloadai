import { useState } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import messages from "../../../../../packages/messages/client-core/en.json";
import { IntervalsIcuConnectionDialog } from "./intervals-icu-connection-dialog";

const fixtures = vi.hoisted(() => ({
  status: { connected: true, authType: "oauth" } as Record<string, unknown>,
  connect: vi.fn(),
  disconnect: vi.fn(),
  startOAuth: vi.fn(),
  syncPlannedWorkouts: vi.fn(),
  openChange: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useParams: () => ({ locale: "en" }) }));
vi.mock("@/lib/store", () => ({ useStore: () => ({ timeFormat: "24h" }) }));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));
vi.mock("@/api/intervals-icu", () => ({
  useIntervalsIcuStatus: () => ({ data: fixtures.status }),
  useConnectIntervalsIcu: () => ({ mutateAsync: fixtures.connect }),
  useDisconnectIntervalsIcu: () => ({ mutateAsync: fixtures.disconnect }),
  useStartIntervalsIcuOAuth: () => ({ mutateAsync: fixtures.startOAuth }),
  useUpdateIntervalsIcuSettings: () => ({ mutateAsync: vi.fn() }),
  useSyncIntervalsIcuPlannedWorkouts: () => ({
    mutateAsync: fixtures.syncPlannedWorkouts,
  }),
}));

function mount({
  keepMounted = false,
  oauthPopupMode = false,
  popupReturnUrl,
}: {
  keepMounted?: boolean;
  oauthPopupMode?: boolean;
  popupReturnUrl?: string;
} = {}) {
  const client = new QueryClient();
  let setParentOpen: (open: boolean) => void;
  function ConditionalParent() {
    const [open, setOpen] = useState(true);
    setParentOpen = setOpen;
    return open || keepMounted ? (
      <IntervalsIcuConnectionDialog
        open={open}
        onOpenChange={(next) => {
          fixtures.openChange(next);
          setOpen(next);
        }}
        handleOAuthResult={false}
        oauthPopupMode={oauthPopupMode}
        popupReturnUrl={popupReturnUrl}
      />
    ) : null;
  }
  const view = render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="en" messages={messages}>
        <ConditionalParent />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return {
    ...view,
    setParentOpen: (open: boolean) => act(() => setParentOpen(open)),
  };
}

beforeEach(() => {
  fixtures.status = { connected: true, authType: "oauth" };
  fixtures.connect.mockReset().mockResolvedValue({});
  fixtures.disconnect.mockReset().mockResolvedValue({ connected: false });
  fixtures.startOAuth.mockReset();
  fixtures.openChange.mockReset();
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Intervals.icu confirmation lifecycle", () => {
  it("resets confirmation after an external close when the parent keeps the component mounted", async () => {
    const view = mount({ keepMounted: true });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Disconnect OAuth" }));
    view.setParentOpen(false);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    view.setParentOpen(true);
    expect(
      screen.getByRole("button", { name: "Disconnect OAuth" }),
    ).toBeVisible();
    expect(
      screen.queryByText("Disconnect Intervals.icu?"),
    ).not.toBeInTheDocument();
    expect(fixtures.disconnect).not.toHaveBeenCalled();
  });
  it.each(["oauth", "api_key"])(
    "keeps %s disconnect confirmation mounted until the user confirms",
    async (authType) => {
      fixtures.status.authType = authType;
      mount();
      const user = userEvent.setup();
      await user.click(
        screen.getByRole("button", {
          name:
            authType === "oauth" ? "Disconnect OAuth" : "Disconnect API Key",
        }),
      );
      expect(screen.getByText("Disconnect Intervals.icu?")).toBeVisible();
      expect(fixtures.openChange).not.toHaveBeenCalled();
      expect(fixtures.disconnect).not.toHaveBeenCalled();
      expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    },
  );

  it.each(["cancel", "escape"])(
    "returns to settings on %s without disconnecting",
    async (action) => {
      mount();
      const user = userEvent.setup();
      await user.click(
        screen.getByRole("button", { name: "Disconnect OAuth" }),
      );
      if (action === "cancel")
        await user.click(screen.getByRole("button", { name: "Cancel" }));
      else await user.keyboard("{Escape}");
      expect(
        screen.getByRole("button", { name: "Disconnect OAuth" }),
      ).toBeVisible();
      expect(fixtures.openChange).not.toHaveBeenCalled();
      expect(fixtures.disconnect).not.toHaveBeenCalled();
    },
  );

  it("shows pending feedback, prevents duplicate requests and closes the parent only after success", async () => {
    let resolve!: (value: { connected: boolean }) => void;
    fixtures.disconnect.mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    mount();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Disconnect OAuth" }));
    await user.dblClick(screen.getByRole("button", { name: /^Disconnect$/ }));
    expect(
      screen.getByRole("button", { name: "Disconnecting..." }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(
      screen.getByRole("button", { name: "Disconnecting..." }),
    ).toBeVisible();
    expect(fixtures.disconnect).toHaveBeenCalledTimes(1);
    expect(fixtures.openChange).not.toHaveBeenCalled();
    resolve({ connected: false });
    await waitFor(() =>
      expect(fixtures.openChange).toHaveBeenCalledWith(false),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(toast.success).toHaveBeenCalledTimes(1);
  });

  it("keeps failed confirmation available for retry", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fixtures.disconnect.mockRejectedValueOnce(
      new Error("Fixture network failure"),
    );
    mount();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Disconnect OAuth" }));
    await user.click(screen.getByRole("button", { name: /^Disconnect$/ }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Fixture network failure"),
    );
    expect(fixtures.openChange).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /^Disconnect$/ })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: /^Disconnect$/ }));
    await waitFor(() =>
      expect(fixtures.openChange).toHaveBeenCalledWith(false),
    );
    expect(fixtures.disconnect).toHaveBeenCalledTimes(2);
  });

  it("keeps API key replacement confirmation mounted and preserves input on cancel", async () => {
    fixtures.status.authType = "api_key";
    fixtures.connect.mockResolvedValueOnce({
      keyChangeConfirmationRequired: true,
    });
    mount();
    const user = userEvent.setup();
    const input = screen.getByLabelText("API Key", { selector: "input" });
    await user.type(input, "fixture-new-key");
    await user.click(screen.getByRole("button", { name: "Save API Key" }));
    expect(screen.getByText("Replace API key?")).toBeVisible();
    expect(fixtures.openChange).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByLabelText("API Key", { selector: "input" })).toHaveValue(
      "fixture-new-key",
    );
    await user.click(screen.getByRole("button", { name: "Save API Key" }));
    await waitFor(() =>
      expect(fixtures.openChange).toHaveBeenCalledWith(false),
    );
  });

  it("saves a confirmed replacement before closing the parent", async () => {
    fixtures.status.authType = "api_key";
    fixtures.connect.mockResolvedValueOnce({
      keyChangeConfirmationRequired: true,
    });
    mount();
    const user = userEvent.setup();
    fireEvent.change(screen.getByLabelText("API Key", { selector: "input" }), {
      target: { value: "fixture-new-key" },
    });
    await user.click(screen.getByRole("button", { name: "Save API Key" }));
    await user.click(screen.getByRole("button", { name: "Replace key" }));
    await waitFor(() =>
      expect(fixtures.openChange).toHaveBeenCalledWith(false),
    );
    expect(fixtures.connect).toHaveBeenLastCalledWith(
      expect.objectContaining({
        apiKey: "fixture-new-key",
        replaceCredentialConfirmed: true,
      }),
    );
  });
});

it("separates a connected account from a failed activity import", () => {
  fixtures.status = {
    connected: true,
    authType: "oauth",
    discoveryCompletedAt: "2026-11-15T14:21:09Z",
    activitySync: {
      status: "FAILED",
      totalCount: 1,
      successCount: 0,
      failedCount: 1,
      skippedCount: 0,
    },
  };
  mount();
  expect(screen.getByText(/Last activity discovery/)).toBeVisible();
  expect(screen.getByText(/Latest activity import: Failed/)).toHaveTextContent(
    "0/1 imported, 1 failed",
  );
  expect(screen.getByText("Connected", { exact: true })).toBeVisible();
});

it("shows independent inbound and outbound planned-workout toggles while keeping outbound activity relay hidden", async () => {
  fixtures.status = {
    connected: true,
    authType: "oauth",
    syncPlannedWorkouts: true,
    exportPlannedWorkouts: true,
    settings: {
      importActivitiesAutomatically: true,
      exportActivitiesAutomatically: false,
      importPlannedWorkouts: true,
      exportPlannedWorkouts: true,
      importWellness: false,
      importAthleteProfile: false,
    },
  };
  mount();
  expect(
    screen.getByText(messages.ThirdPartyConnections.intervalsIcu.syncPlannedWorkouts),
  ).toBeVisible();
  expect(
    screen.queryByText(messages.ThirdPartyConnections.intervalsIcu.exportActivities),
  ).not.toBeInTheDocument();
  expect(
    screen.getByText(messages.ThirdPartyConnections.intervalsIcu.exportPlannedWorkouts),
  ).toBeVisible();
  expect(
    screen.getByRole("button", {
      name: messages.ThirdPartyConnections.intervalsIcu.syncPlannedWorkoutsNow,
    }),
  ).toBeVisible();
});

it("shows permission-missing or partial-failure warning instead of success toast when manual planned workout sync degrades", async () => {
  fixtures.status = {
    connected: true,
    authType: "oauth",
    syncPlannedWorkouts: true,
    exportPlannedWorkouts: true,
  };
  fixtures.syncPlannedWorkouts.mockReset();

  // Case 1: 403 inbound permission missing
  fixtures.syncPlannedWorkouts.mockResolvedValueOnce({
    plannedWorkouts: {
      enabled: true,
      outcome: "SUCCESS",
      import: { failed: 0, permissionMissing: true },
      export: { failed: 0 },
    },
    status: {
      connected: true,
      authType: "oauth",
      plannedWorkoutSync: { inboundPermissionMissing: true },
    },
  });

  const view = mount();
  const user = userEvent.setup();
  await user.click(
    screen.getByRole("button", {
      name: messages.ThirdPartyConnections.intervalsIcu.syncPlannedWorkoutsNow,
    }),
  );
  await waitFor(() =>
    expect(toast.warning).toHaveBeenCalledWith(
      messages.ThirdPartyConnections.intervalsIcu.inboundPermissionMissingHint,
    ),
  );
  expect(toast.success).not.toHaveBeenCalled();

  // Case 2: PARTIAL_FAILURE / failed > 0
  vi.mocked(toast.warning).mockClear();
  fixtures.syncPlannedWorkouts.mockResolvedValueOnce({
    plannedWorkouts: {
      enabled: true,
      outcome: "PARTIAL_FAILURE",
      import: { failed: 1 },
      export: { failed: 0 },
    },
    status: {
      connected: true,
      authType: "oauth",
      plannedWorkoutSync: { inboundPermissionMissing: false },
    },
  });
  await user.click(
    screen.getByRole("button", {
      name: messages.ThirdPartyConnections.intervalsIcu.syncPlannedWorkoutsNow,
    }),
  );
  await waitFor(() =>
    expect(toast.warning).toHaveBeenCalledWith(
      messages.ThirdPartyConnections.intervalsIcu.syncPlannedWorkoutsPartialFailure,
    ),
  );
  expect(toast.success).not.toHaveBeenCalled();

  // Case 3: full success
  vi.mocked(toast.warning).mockClear();
  fixtures.syncPlannedWorkouts.mockResolvedValueOnce({
    plannedWorkouts: {
      enabled: true,
      outcome: "SUCCESS",
      import: { failed: 0 },
      export: { failed: 0 },
    },
    status: {
      connected: true,
      authType: "oauth",
      plannedWorkoutSync: { inboundPermissionMissing: false },
    },
  });
  await user.click(
    screen.getByRole("button", {
      name: messages.ThirdPartyConnections.intervalsIcu.syncPlannedWorkoutsNow,
    }),
  );
  await waitFor(() =>
    expect(toast.success).toHaveBeenCalledWith(
      messages.ThirdPartyConnections.intervalsIcu.syncPlannedWorkoutsSuccess,
    ),
  );
  expect(toast.warning).not.toHaveBeenCalled();
  view.unmount();
});

it("aborts cleanly without hijacking main tab when user closes blank OAuth popup mid-flight", async () => {
  fixtures.status = { connected: false, oauthEnabled: true };
  let resolveOAuth!: (val: { authorizationUrl: string }) => void;
  fixtures.startOAuth.mockImplementationOnce(
    () =>
      new Promise<{ authorizationUrl: string }>((resolve) => {
        resolveOAuth = resolve;
      }),
  );

  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    value: 1280,
  });
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query: string) =>
      ({
        matches: false,
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }) as unknown as MediaQueryList,
  );
  const fakePopup = {
    closed: false,
    focus: vi.fn(),
    close: vi.fn(),
    location: { href: "about:blank" },
  };
  vi.spyOn(window, "open").mockReturnValueOnce(fakePopup as unknown as Window);
  const assignSpy = vi.fn();
  const originalLocation = window.location;
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { ...originalLocation, href: "http://localhost:3002/en/onboarding", assign: assignSpy },
  });

  try {
    const view = mount({
      oauthPopupMode: true,
      popupReturnUrl: "http://localhost:3002/en/oauth/popup-complete?provider=intervals_icu&source=onboarding",
    });
    const user = userEvent.setup();
    const connectBtn = screen.getByRole("button", {
      name: "Connect Intervals.icu",
    });
    await user.click(connectBtn);

    // User manually closes the blank popup before startIntervalsIcuOAuth resolves
    fakePopup.closed = true;
    await act(async () => {
      resolveOAuth({ authorizationUrl: "https://intervals.icu/oauth/authorize?state=abc" });
    });

    await waitFor(() => expect(connectBtn).not.toBeDisabled());
    expect(assignSpy).not.toHaveBeenCalled();
    expect(fakePopup.location.href).toBe("about:blank");
    view.unmount();
  } finally {
    Object.defineProperty(window, "location", {
      configurable: true,
      value: originalLocation,
    });
  }
});
