import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Sidebar from "./Sidebar";
import {
  COACH_FLYOUT_CLOSE_DELAY_MS,
  COACH_FLYOUT_OPEN_DELAY_MS,
} from "./CollapsedCoachFlyout";
import { resetCoachSidStoreForTests } from "@/app/[locale]/(main)/ai-coach/coach-sid-store";

const mocks = vi.hoisted(() => ({
  collapsed: false,
  pathname: "/",
  replace: vi.fn(),
  push: vi.fn(),
  canAccess: true,
  searchParams: new URLSearchParams(),
  aiState: "enabled",
  isDesktopSelfHost: false,
}));

vi.mock("@/hooks/use-runtime-environment", () => ({
  useRuntimeEnvironment: () => ({ isDesktopSelfHost: mocks.isDesktopSelfHost }),
}));

vi.mock("@/components/TopBar", () => ({
  TopBar: ({ settingsControl }: { settingsControl: React.ReactNode }) => (
    <div data-testid="sidebar-account-menu">{settingsControl}</div>
  ),
}));

vi.mock("@/components/notifications/NotificationDrawer", () => ({
  NotificationDrawer: () => <button>Notifications</button>,
}));

vi.mock("@/api/runtime-capabilities", () => ({
  runtimeCapabilityAvailable: (capability: { state: string } | undefined) =>
    capability === undefined || capability.state === "enabled",
  useRuntimeCapability: () => ({ state: mocks.aiState }),
}));

vi.mock("next/dynamic", () => ({
  default: () =>
    function MockCoachHistory({
      activeSid,
      heading,
      onSelectSession,
      onNewChat,
      onViewAll,
      onNestedOverlayOpenChange,
    }: {
      activeSid: string;
      heading: React.ReactNode;
      onSelectSession: (id: string) => void;
      onNewChat: () => void;
      onViewAll: () => void;
      onNestedOverlayOpenChange?: (open: boolean) => void;
    }) {
      return (
        <div data-testid="coach-history">
          {heading}
          {activeSid}
          <input aria-label="Filter chats" />
          <button onClick={() => onSelectSession("session-124")}>
            Another chat
          </button>
          <button onClick={onNewChat}>New chat</button>
          <button onClick={onViewAll}>View all</button>
          <button onClick={() => onNestedOverlayOpenChange?.(true)}>
            Open nested dialog
          </button>
          <button onClick={() => onNestedOverlayOpenChange?.(false)}>
            Close nested dialog
          </button>
        </div>
      );
    },
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => mocks.searchParams,
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({
    href,
    children,
    ...props
  }: React.ComponentProps<"a"> & { href: string }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  usePathname: () => mocks.pathname,
  useRouter: () => ({ replace: mocks.replace, push: mocks.push }),
}));

vi.mock("next-intl", () => ({
  useTranslations: () => {
    const labels: Record<string, string> = {
      activities: "Activities",
      analysis: "Training tools",
      appName: "Trainingload.ai Personal",
      calendar: "Calendar",
      coach: "Coach",
      collapse: "Collapse sidebar",
      dashboard: "Overview",
      expand: "Expand sidebar",
      home: "Overview",
      navigationLabel: "Primary navigation",
      plan: "Plan",
      resize: "Resize sidebar",
      secondaryNavigationLabel: "Secondary navigation",
      settings: "Settings",
      spaceSwitcherLabel: "Switch workspace",
      trainingSpace: "Training",
    };
    return (key: string) => labels[key] ?? key;
  },
}));

vi.mock("@/hooks/use-mobile", () => ({
  useCompactSidebarViewport: () => false,
}));

vi.mock("@/hooks/use-persisted-sidebar-collapsed", () => ({
  usePersistedSidebarCollapsed: () => ({
    collapsed: mocks.collapsed,
    toggleCollapsed: vi.fn(),
  }),
}));

vi.mock("@deployment/managed-ui", () => ({
  useAccessNavigationGuard: () => ({
    canAccess: mocks.canAccess,
    guardNavigation: vi.fn(),
    pricingOpen: false,
    setPricingOpen: vi.fn(),
  }),
  AccessOptionsDialog: () => null,
}));

beforeEach(() => {
  resetCoachSidStoreForTests();
  mocks.collapsed = false;
  mocks.pathname = "/";
  mocks.searchParams = new URLSearchParams();
  mocks.aiState = "enabled";
  mocks.isDesktopSelfHost = false;
  mocks.replace.mockReset();
  mocks.push.mockReset();
  mocks.canAccess = true;
  window.history.replaceState({}, "", "/");
  const values = new Map<string, string>();
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: {
      clear: () => values.clear(),
      getItem: (key: string) => values.get(key) ?? null,
      key: (index: number) => [...values.keys()][index] ?? null,
      get length() {
        return values.size;
      },
      removeItem: (key: string) => values.delete(key),
      setItem: (key: string, value: string) => values.set(key, value),
    } satisfies Storage,
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("workspace sidebar", () => {
  it.each([false, true])(
    "keeps training links, account and chats together in the workspace (native: %s)",
    (native) => {
      mocks.isDesktopSelfHost = native;
      render(<Sidebar />);
      const navigation = screen.getByRole("navigation", {
        name: "Primary navigation",
      });
      expect(
        [...navigation.querySelectorAll("a")].map((link) => link.textContent),
      ).toEqual(["Overview", "Calendar", "Activities"]);
      expect(screen.getByTestId("sidebar-account-menu")).toBeInTheDocument();
      expect(screen.getByTestId("coach-history")).toBeInTheDocument();
    },
  );

  it("shows only the Coach access entry when membership is required", () => {
    mocks.canAccess = false;
    render(<Sidebar />);
    expect(screen.getByRole("link", { name: "Coach" })).toBeInTheDocument();
    expect(screen.queryByTestId("coach-history")).not.toBeInTheDocument();
  });

  it("hides the coach workspace in web mode when the server disables AI", () => {
    mocks.aiState = "disabled";
    render(<Sidebar />);
    expect(
      screen.queryByRole("link", { name: "Coach" }),
    ).not.toBeInTheDocument();
  });

  it("keeps the Coach setup entry in the native app when AI is not configured", () => {
    mocks.isDesktopSelfHost = true;
    mocks.aiState = "disabled";
    render(<Sidebar />);
    expect(screen.getByRole("link", { name: "Coach" })).toBeInTheDocument();
    expect(screen.queryByTestId("coach-history")).not.toBeInTheDocument();
  });

  it("renders the official glass brand icon in the collapsed sidebar without tooltip or hover background", () => {
    vi.useFakeTimers();
    mocks.collapsed = true;
    render(<Sidebar />);

    const brandLink = screen.getByRole("link", { name: "Trainingload.ai" });
    expect(brandLink).toHaveAttribute("href", "/");
    expect(brandLink).not.toHaveAttribute("title");
    expect(brandLink).not.toHaveAttribute("data-state");
    expect(brandLink.className).not.toMatch(/\bhover:bg-/);

    fireEvent.pointerMove(brandLink);
    fireEvent.mouseEnter(brandLink);
    fireEvent.focus(brandLink);
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

    const brandImage = brandLink.querySelector("img");
    expect(brandImage).not.toBeNull();
    expect(brandImage?.getAttribute("src") ?? "").toContain("LOGO.png");
    expect(brandImage?.getAttribute("src") ?? "").not.toContain(
      "trainingload-mark",
    );
    expect(brandImage?.className).toContain("size-6");
    expect(brandImage?.className).toContain("dark:ring-1");
  });

  it("keeps named navigation icons when collapsed without bare Coach text", () => {
    mocks.collapsed = true;
    render(<Sidebar />);
    expect(
      screen.getByRole("link", { name: "Overview" }).closest("aside"),
    ).toHaveStyle({ width: "48px" });
    const coachButton = screen.getByRole("button", { name: "Coach" });
    expect(coachButton).toBeInTheDocument();
    expect(coachButton.querySelector("svg")).not.toBeNull();
    expect(coachButton.textContent).toBe("");
    expect(screen.queryByText("Coach")).not.toBeInTheDocument();
    expect(screen.queryByTestId("coach-history")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("separator", { name: "Resize sidebar" }),
    ).not.toBeInTheDocument();
  });

  it("highlights the collapsed Coach icon with the active indicator on /ai-coach", () => {
    mocks.collapsed = true;
    mocks.pathname = "/ai-coach";
    render(<Sidebar />);

    const coachButton = screen.getByRole("button", { name: "Coach" });
    expect(coachButton).toHaveAttribute("aria-current", "page");
    expect(coachButton.className).toContain("bg-nav-active");
    expect(coachButton.className).toContain("before:bg-brand");
    expect(coachButton.querySelector("svg")).not.toBeNull();
  });

  it("opens the Coach flyout on hover with intent delay, keeps it open when moving into the panel, and closes on leave", () => {
    vi.useFakeTimers();
    mocks.collapsed = true;
    mocks.pathname = "/calendar";
    render(<Sidebar />);

    const trigger = screen.getByRole("button", { name: "Coach" });
    fireEvent.mouseEnter(trigger);
    expect(screen.queryByTestId("coach-history")).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(COACH_FLYOUT_OPEN_DELAY_MS);
    });
    expect(screen.getByTestId("coach-history")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New chat" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Another chat" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "View all" })).toBeInTheDocument();

    // Moving from trigger into the flyout panel cancels the close timer.
    const flyoutContent = screen.getByRole("dialog", { name: "Coach" });
    fireEvent.mouseLeave(trigger);
    act(() => {
      vi.advanceTimersByTime(COACH_FLYOUT_CLOSE_DELAY_MS / 2);
    });
    fireEvent.mouseEnter(flyoutContent);
    act(() => {
      vi.advanceTimersByTime(COACH_FLYOUT_CLOSE_DELAY_MS * 2);
    });
    expect(screen.getByTestId("coach-history")).toBeInTheDocument();

    // Leaving the flyout panel closes it after the close delay.
    fireEvent.mouseLeave(flyoutContent);
    act(() => {
      vi.advanceTimersByTime(COACH_FLYOUT_CLOSE_DELAY_MS - 10);
    });
    expect(screen.getByTestId("coach-history")).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(20);
    });
    expect(screen.queryByTestId("coach-history")).not.toBeInTheDocument();
  });

  it("keeps the hover-opened Coach flyout open while a text input is focused or a nested overlay is open", () => {
    vi.useFakeTimers();
    mocks.collapsed = true;
    render(<Sidebar />);

    const trigger = screen.getByRole("button", { name: "Coach" });
    fireEvent.mouseEnter(trigger);
    act(() => {
      vi.advanceTimersByTime(COACH_FLYOUT_OPEN_DELAY_MS);
    });

    const flyoutContent = screen.getByRole("dialog", { name: "Coach" });
    const filterInput = screen.getByLabelText("Filter chats");
    filterInput.focus();

    fireEvent.mouseLeave(trigger);
    fireEvent.mouseLeave(flyoutContent);
    act(() => {
      vi.advanceTimersByTime(COACH_FLYOUT_CLOSE_DELAY_MS * 2);
    });
    expect(screen.getByTestId("coach-history")).toBeInTheDocument();

    // Even after input blurs, an open nested overlay (e.g. search/rename/delete dialog) keeps it open.
    fireEvent.click(screen.getByRole("button", { name: "Open nested dialog" }));
    filterInput.blur();
    act(() => {
      vi.advanceTimersByTime(COACH_FLYOUT_CLOSE_DELAY_MS * 2);
    });
    expect(screen.getByTestId("coach-history")).toBeInTheDocument();

    // Once the nested overlay closes and pointer leaves again, it closes normally.
    fireEvent.click(screen.getByRole("button", { name: "Close nested dialog" }));
    fireEvent.mouseLeave(flyoutContent);
    act(() => {
      vi.advanceTimersByTime(COACH_FLYOUT_CLOSE_DELAY_MS);
    });
    expect(screen.queryByTestId("coach-history")).not.toBeInTheDocument();
  });

  it("toggles the Coach flyout on click and closes it after selecting a session, starting a new chat, or viewing all", () => {
    mocks.collapsed = true;
    mocks.pathname = "/calendar";
    render(<Sidebar />);

    const trigger = screen.getByRole("button", { name: "Coach" });

    // Click to open and select a session -> navigates and closes.
    fireEvent.click(trigger);
    expect(screen.getByTestId("coach-history")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Another chat" }));
    expect(mocks.push).toHaveBeenCalledWith("/ai-coach?sid=session-124");
    expect(screen.queryByTestId("coach-history")).not.toBeInTheDocument();

    // Click to open and start a new chat -> navigates and closes.
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("button", { name: "New chat" }));
    expect(mocks.push).toHaveBeenLastCalledWith("/ai-coach");
    expect(screen.queryByTestId("coach-history")).not.toBeInTheDocument();

    // Click to open and view all -> navigates and closes.
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("button", { name: "View all" }));
    expect(mocks.push).toHaveBeenLastCalledWith("/ai-coach?view=history", {
      scroll: false,
    });
    expect(screen.queryByTestId("coach-history")).not.toBeInTheDocument();

    // Click twice toggles open -> closed.
    fireEvent.click(trigger);
    expect(screen.getByTestId("coach-history")).toBeInTheDocument();
    fireEvent.click(trigger);
    expect(screen.queryByTestId("coach-history")).not.toBeInTheDocument();

    // Click to open then press Escape -> closes.
    fireEvent.click(trigger);
    expect(screen.getByTestId("coach-history")).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("dialog", { name: "Coach" }), {
      key: "Escape",
    });
    expect(screen.queryByTestId("coach-history")).not.toBeInTheDocument();
  });

  it("does not steal focus from the active page element when opened by hover", () => {
    vi.useFakeTimers();
    mocks.collapsed = true;
    render(
      <div>
        <input aria-label="Main editor" />
        <Sidebar />
      </div>,
    );

    const mainEditor = screen.getByLabelText("Main editor");
    mainEditor.focus();
    expect(document.activeElement).toBe(mainEditor);

    const trigger = screen.getByRole("button", { name: "Coach" });
    fireEvent.mouseEnter(trigger);
    act(() => {
      vi.advanceTimersByTime(COACH_FLYOUT_OPEN_DELAY_MS);
    });

    expect(screen.getByTestId("coach-history")).toBeInTheDocument();
    expect(document.activeElement).toBe(mainEditor);
  });

  it("renders a Coach icon link instead of bare text when collapsed without full Coach access", () => {
    mocks.collapsed = true;
    mocks.canAccess = false;
    render(<Sidebar />);

    const coachLink = screen.getByRole("link", { name: "Coach" });
    expect(coachLink).toBeInTheDocument();
    expect(coachLink.querySelector("svg")).not.toBeNull();
    expect(screen.queryByTestId("coach-history")).not.toBeInTheDocument();
  });

  it("omits the retired Plan navigation entry and highlights Calendar on template routes", () => {
    mocks.pathname = "/plans/templates/finish-5k";

    render(<Sidebar />);

    expect(screen.queryByRole("link", { name: "Plan" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Calendar" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it.each([
    ["/competitions", "Calendar"],
    ["/health", "Overview"],
    ["/notifications", "Overview"],
    ["/activities/stats", "Activities"],
    ["/activities/act-99", "Activities"],
    ["/dashboard/fitness-metric", "Overview"],
    ["/metrics/pmc", "Overview"],
  ])(
    "highlights parent primary navigation %s -> %s on standalone secondary routes",
    (pathname, expectedParentLabel) => {
      mocks.pathname = pathname;
      render(<Sidebar />);

      const nav = screen.getByRole("navigation", {
        name: "Primary navigation",
      });
      const activeLinks = [...nav.querySelectorAll('a[aria-current="page"]')];
      expect(activeLinks).toHaveLength(1);
      expect(activeLinks[0]).toHaveAccessibleName(expectedParentLabel);
    },
  );

  it("resizes the training sidebar with the keyboard and persists it", () => {
    render(<Sidebar />);

    fireEvent.keyDown(
      screen.getByRole("separator", { name: "Resize sidebar" }),
      { key: "ArrowRight" },
    );

    expect(window.localStorage.getItem("sidebar:width:v2")).toBe("212");
  });

  it("persists the width after dragging the resize handle", () => {
    render(<Sidebar />);

    const separator = screen.getByRole("separator", {
      name: "Resize sidebar",
    });
    const sidebar = separator.closest("aside");
    expect(sidebar).not.toBeNull();
    Object.defineProperty(sidebar, "offsetWidth", {
      configurable: true,
      get: () => Number.parseFloat(sidebar?.style.width || "0"),
    });

    fireEvent.mouseDown(separator, { button: 0, clientX: 204 });
    fireEvent.mouseMove(window, { clientX: 260 });
    fireEvent.mouseUp(window, { clientX: 260 });

    expect(window.localStorage.getItem("sidebar:width:v2")).toBe("260");
  });

  it("keeps the same width when switching from training to coach", () => {
    const { rerender } = render(<Sidebar />);

    fireEvent.keyDown(
      screen.getByRole("separator", { name: "Resize sidebar" }),
      { key: "ArrowRight" },
    );

    mocks.pathname = "/ai-coach";
    rerender(<Sidebar />);

    expect(
      screen.getByRole("separator", { name: "Resize sidebar" }),
    ).toHaveAttribute("aria-valuenow", "212");
    expect(window.localStorage.getItem("sidebar:width:v2")).toBe("212");
  });

  it("keeps the training navigation available in Coach", () => {
    mocks.pathname = "/ai-coach";
    mocks.searchParams = new URLSearchParams("sid=session-123");

    render(<Sidebar />);

    expect(screen.getByTestId("coach-history")).toHaveTextContent(
      "session-123",
    );
    expect(
      screen.getByRole("navigation", { name: "Primary navigation" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Settings" })).toBeInTheDocument();
  });

  it("highlights the address-bar sid when searchParams has not caught up", () => {
    mocks.pathname = "/ai-coach";
    mocks.searchParams = new URLSearchParams();
    window.history.replaceState({}, "", "/ai-coach?sid=session-123");

    render(<Sidebar />);

    expect(screen.getByTestId("coach-history")).toHaveTextContent(
      "session-123",
    );
  });

  it("opens chats from a training page without carrying unrelated query parameters", () => {
    mocks.pathname = "/calendar";
    mocks.searchParams = new URLSearchParams("date=2026-11-22");
    render(<Sidebar />);
    fireEvent.click(screen.getByRole("button", { name: "Another chat" }));
    expect(mocks.push).toHaveBeenCalledWith("/ai-coach?sid=session-124");
    fireEvent.click(screen.getByRole("button", { name: "New chat" }));
    expect(mocks.push).toHaveBeenLastCalledWith("/ai-coach");
  });

  it("leaves the current session open when clicking the Coach heading", () => {
    mocks.pathname = "/ai-coach";
    mocks.searchParams = new URLSearchParams("sid=session-123");
    render(<Sidebar />);
    fireEvent.click(screen.getByRole("link", { name: "Coach" }));
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(
      screen.getByRole("link", { name: "Coach" }).querySelector("svg"),
    ).toBeNull();
    expect(screen.getByTestId("coach-history")).toHaveTextContent(
      "session-123",
    );
  });

  it("renders Hugeicons across navigation, settings, and collapsed coach trigger without Lucide Sparkles", () => {
    mocks.collapsed = true;
    render(<Sidebar />);

    const navIcons = [
      screen.getByRole("link", { name: "Overview" }).querySelector("svg"),
      screen.getByRole("link", { name: "Calendar" }).querySelector("svg"),
      screen.getByRole("link", { name: "Activities" }).querySelector("svg"),
      screen.getByRole("link", { name: "Settings" }).querySelector("svg"),
      screen.getByRole("button", { name: "Coach" }).querySelector("svg"),
    ];

    for (const svg of navIcons) {
      expect(svg).not.toBeNull();
      expect(svg).toHaveAttribute("aria-hidden", "true");
      expect(svg).toHaveAttribute("stroke-width", "1.75");
      expect(svg?.getAttribute("class") ?? "").not.toContain("lucide");
    }
  });

  it.each([false, true])(
    "keeps a compact vertical group gap between primary navigation and Coach (collapsed: %s)",
    (collapsed) => {
      mocks.collapsed = collapsed;
      render(<Sidebar />);

      const navigation = screen.getByRole("navigation", {
        name: "Primary navigation",
      });
      const coachSection = navigation.nextElementSibling;

      expect(navigation.className).toContain("pb-1");
      expect(navigation.className).not.toContain("pb-3");
      expect(coachSection?.className).toContain("pt-2");
      expect(coachSection?.className).not.toContain("pt-3");
    },
  );
});
