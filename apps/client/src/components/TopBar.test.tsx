import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { TopBar } from "./TopBar";

const mocks = vi.hoisted(() => ({
  canSignOut: true,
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
    isPending: false,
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
  NotificationDrawer: () => null,
}));

vi.mock("@/components/change-theme-button", () => ({
  ChangeThemeButton: () => null,
}));

vi.mock("@/components/locale-switcher", () => ({
  default: () => null,
}));

vi.mock("./ui/ThemeLogo", () => ({
  default: () => <span>Trainingload.ai</span>,
}));

vi.mock("@deployment/managed-ui", () => ({
  useGuestAccessText: () => (key: string) => key,
  ManagedAccountMenuItem: () => null,
  DeploymentAccountBadge: () => null,
  DeploymentAccountUsage: () => null,
  DeploymentUnauthenticatedAccountAction: () => null,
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
});
