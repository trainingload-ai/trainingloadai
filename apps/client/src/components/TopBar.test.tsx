import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { TopBar } from "./TopBar";

const mocks = vi.hoisted(() => ({
  canSignOut: true,
  isPending: false,
  name: "victor" as string | null | undefined,
  pathname: "/usage",
}));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ cancelQueries: vi.fn() }),
}));

vi.mock("next-themes", () => ({
  useTheme: () => ({ setTheme: vi.fn() }),
}));

vi.mock("next-intl", () => ({
  useLocale: () => "zh",
  useTranslations: () => (key: string) => key,
}));

vi.mock("next/navigation", () => ({
  useParams: () => ({}),
}));

vi.mock("@/lib/auth", () => ({
  authClient: { signOut: vi.fn() },
}));

vi.mock("@/public-demo/public-demo-provider", () => ({
  usePublicDemo: () => ({ active: false }),
}));

vi.mock("@/public-demo/use-viewer-session", () => ({
  useViewerSession: () => ({
    data: { user: { name: mocks.name } },
    isPending: mocks.isPending,
  }),
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({
    children,
    href,
    passHref: _passHref,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
    passHref?: boolean;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  usePathname: () => mocks.pathname,
  useRouter: () => ({ replace: vi.fn() }),
}));

vi.mock("@/lib/config", () => ({
  getBaseUrl: () => "/",
  isAuthUiEnabled: () => true,
}));

vi.mock("@/components/notifications/NotificationDrawer", () => ({
  NotificationDrawer: () => <span data-testid="notification-drawer" />,
}));

vi.mock("@/components/change-theme-button", () => ({
  ChangeThemeButton: () => <span data-testid="theme-toggle" />,
}));

vi.mock("@/components/locale-switcher", () => ({
  default: () => <span data-testid="locale-switcher" />,
}));

vi.mock("./ui/ThemeLogo", () => ({
  default: () => <span>Trainingload.ai</span>,
}));

vi.mock("@deployment/managed-ui", () => ({
  useGuestAccessText: () => (key: string) => key,
  ManagedAccountMenuItem: () => null,
  DeploymentAccountBadge: ({ compact }: { compact?: boolean }) => (
    <span data-testid={compact ? "mobile-plan-badge" : "desktop-plan-badge"}>
      FREE
    </span>
  ),
  DeploymentAccountUsage: () => null,
  DeploymentUnauthenticatedAccountAction: () => (
    <span data-testid="unauthenticated-action" />
  ),
}));

vi.mock("@/api/self-host-bootstrap", () => ({
  useSelfHostSessionPolicy: () => ({
    canSignOut: mocks.canSignOut,
  }),
}));

vi.mock("@/i18n/routing", () => ({
  localeNativeLabel: (locale: string) => locale,
  routing: { locales: ["zh", "en"] },
}));

vi.mock("@/lib/locale-preference", () => ({
  persistLocalePreference: vi.fn(),
}));

vi.mock("@/lib/locale-navigation", () => ({
  localeNavigationHref: vi.fn(),
  localeNavigationQuery: vi.fn(() => ({})),
  replaceBrowserLocation: vi.fn(),
}));

describe("TopBar account presentation", () => {
  beforeEach(() => {
    mocks.canSignOut = true;
    mocks.isPending = false;
    mocks.name = "victor";
    mocks.pathname = "/usage";
  });

  describe.each(["sidebar", "rail", "workspace"] as const)(
    "%s account",
    (placement) => {
      it.each([undefined, null, "", " \t "])(
        "uses the account fallback for name %j",
        (name) => {
          mocks.name = name;
          render(<TopBar placement={placement} />);

          const trigger = screen.getByRole("button", { name: "account" });
          expect(trigger).toHaveAttribute("title", "account");
          expect(trigger).toHaveTextContent("account");
          expect(
            trigger.querySelector('[data-slot="avatar-fallback"] svg'),
          ).toBeInTheDocument();
        },
      );

      it("keeps an unnamed collapsed account accessible and usable", async () => {
        const user = userEvent.setup();
        mocks.name = null;
        render(<TopBar placement={placement} collapsed />);

        const trigger = screen.getByRole("button", { name: "account" });
        expect(trigger).toHaveAttribute("title", "account");
        await user.click(trigger);
        expect(
          await screen.findByRole("menuitem", { name: "settings" }),
        ).toBeInTheDocument();
      });
    },
  );

  it("opens the exercise library alongside the other sidebar account destinations", async () => {
    const user = userEvent.setup();
    render(<TopBar placement="sidebar" />);
    await user.click(
      await screen.findByRole("button", { name: "account: victor" }),
    );
    const entry = screen.getByRole("menuitem", { name: "title" });
    expect(entry.closest("a")).toHaveAttribute("href", "/exercise-library");
  });

  it("uses the trimmed name and its initial for a named account", () => {
    mocks.name = "  Example User  ";
    render(<TopBar placement="workspace" />);

    const trigger = screen.getByRole("button", {
      name: "account: Example User",
    });
    expect(trigger).toHaveAttribute("title", "Example User");
    expect(
      trigger.querySelector('[data-slot="avatar-fallback"]'),
    ).toHaveTextContent("E");
    expect(screen.getByText("Example User")).toBeInTheDocument();
  });

  it("aligns workspace sidebar account avatar and plan badge columns with the footer action row", () => {
    render(<TopBar placement="workspace" />);

    const trigger = screen.getByRole("button", { name: "account: victor" });
    expect(trigger).toHaveClass("gap-0", "pl-0", "pr-2");

    const avatarSlot = trigger.querySelector('[data-slot="avatar"]')?.parentElement;
    expect(avatarSlot).toHaveClass("w-8", "items-center", "justify-center");

    const badgeSlot = screen.getByTestId("desktop-plan-badge").parentElement;
    expect(badgeSlot).toHaveClass(
      "hidden",
      "w-17",
      "items-center",
      "justify-center",
      "empty:hidden",
      "pc:flex",
    );
  });

  it("keeps appearance and language in settings when the account menu moves to the sidebar", async () => {
    const user = userEvent.setup();
    mocks.canSignOut = false;
    render(<TopBar placement="sidebar" />);

    await user.click(
      await screen.findByRole("button", { name: "account: victor" }),
    );

    expect(
      await screen.findByText("account", { selector: "[role=menuitem]" }),
    ).toBeInTheDocument();
    expect(screen.getByText("settings")).toBeInTheDocument();
    expect(
      screen.queryByRole("menuitem", { name: "theme" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("menuitem", { name: "language" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("signOut")).not.toBeInTheDocument();
  });

  it("keeps an accessible account trigger when the desktop sidebar collapses", async () => {
    render(<TopBar placement="sidebar" collapsed />);
    expect(
      await screen.findByRole("button", { name: "account: victor" }),
    ).toHaveAttribute("title", "victor");
  });

  it("keeps sign-out for a credential session", async () => {
    const user = userEvent.setup();
    render(<TopBar />);

    const accountTriggers = await screen.findAllByLabelText("account");
    await user.click(accountTriggers[0]!);
    expect(await screen.findByText("signOut")).toBeInTheDocument();
  });

  it("does not expose sign-out for a local-owner session", async () => {
    const user = userEvent.setup();
    mocks.canSignOut = false;

    render(<TopBar />);

    const accountTriggers = await screen.findAllByLabelText("account");
    await user.click(accountTriggers[0]!);
    expect(await screen.findByText("settings")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("signOut")).toBeNull());
  });

  it("closes the account menu after client navigation", async () => {
    const user = userEvent.setup();
    const view = render(<TopBar />);

    const accountTriggers = await screen.findAllByLabelText("account");
    await user.click(accountTriggers[0]!);
    expect(await screen.findByText("signOut")).toBeInTheDocument();

    mocks.pathname = "/account";
    view.rerender(<TopBar reloadOnLocaleChange />);

    await waitFor(() => expect(screen.queryByText("signOut")).toBeNull());
  });

  it("shows notifications, account trigger, and plan badges by default in header mode", async () => {
    render(<TopBar />);

    expect(await screen.findByTestId("notification-drawer")).toBeInTheDocument();
    expect(screen.getByTestId("mobile-plan-badge")).toBeInTheDocument();
    expect(screen.getByTestId("desktop-plan-badge")).toBeInTheDocument();
    expect(screen.getByLabelText("account")).toBeInTheDocument();
    expect(screen.getByText("victor")).toBeInTheDocument();
    expect(screen.getByTestId("theme-toggle")).toBeInTheDocument();
    expect(screen.getByTestId("locale-switcher")).toBeInTheDocument();
  });

  it("hides notifications, account trigger, and plan badges while keeping centered logo and preferences when hideAccountControls is true", async () => {
    render(<TopBar hideAccountControls />);

    await waitFor(() =>
      expect(screen.getAllByText("Trainingload.ai")).toHaveLength(2),
    );
    const brandLinks = screen.getAllByRole("link", {
      name: "Trainingload.ai",
    });
    expect(brandLinks).toHaveLength(2);
    expect(brandLinks[0]).toHaveClass("left-1/2", "-translate-x-1/2");

    expect(screen.queryByTestId("mobile-plan-badge")).not.toBeInTheDocument();
    expect(screen.queryByTestId("desktop-plan-badge")).not.toBeInTheDocument();
    expect(screen.queryByTestId("notification-drawer")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("account")).not.toBeInTheDocument();
    expect(screen.queryByText("victor")).not.toBeInTheDocument();
    expect(screen.queryByText("FREE")).not.toBeInTheDocument();

    expect(screen.getByTestId("theme-toggle")).toBeInTheDocument();
    expect(screen.getByTestId("locale-switcher")).toBeInTheDocument();
  });

  it("does not render account skeletons while session is pending when hideAccountControls is true", () => {
    mocks.isPending = true;
    const { container } = render(<TopBar hideAccountControls />);

    expect(
      container.querySelector('[data-slot="skeleton"]'),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("theme-toggle")).toBeInTheDocument();
    expect(screen.getByTestId("locale-switcher")).toBeInTheDocument();
  });
});
