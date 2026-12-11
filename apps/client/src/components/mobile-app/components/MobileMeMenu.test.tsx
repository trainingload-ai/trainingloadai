import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { MobileMeMenu } from "./MobileMeMenu";

vi.mock("next-intl", () => ({
  useLocale: () => "zh",
  useTranslations: () => (key: string) => key,
}));

vi.mock("next/navigation", () => ({
  useParams: () => ({}),
}));

vi.mock("next-themes", () => ({
  useTheme: () => ({ setTheme: vi.fn() }),
}));

vi.mock("@/i18n/routing", () => ({
  routing: { locales: ["zh", "en"] },
  localeNativeLabel: (value: string) => value,
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...props }: React.ComponentProps<"a">) => (
    <a href={String(href)} {...props}>
      {children}
    </a>
  ),
  usePathname: () => "/me",
  useRouter: () => ({ replace: vi.fn() }),
}));

vi.mock("@/lib/store", () => ({
  useStore: () => ({
    systemUnit: "metric",
    powerUnit: "watts",
    chartXaxis: "distance",
    timeFormat: "24h",
    theme: "system",
    updateSetting: vi.fn(),
    loadSettings: vi.fn(),
  }),
}));

vi.mock("@deployment/managed-ui", () => ({
  DeploymentAccountNavigation: () => null,
  MobileConnectionsPanel: () => null,
  MobileAccountSettingsPanel: () => null,
  MobileEmailPanel: () => null,
  MobilePasswordPanel: () => null,
}));

vi.mock("./MobileSidePage", () => ({
  MobileSidePage: ({
    open,
    children,
  }: {
    open: boolean;
    children: React.ReactNode;
  }) => (open ? <div>{children}</div> : null),
}));

vi.mock("./MobileSheet", () => ({
  MobileSheet: () => null,
}));

vi.mock("./MobileMeActivityFeed", () => ({
  MobileMeActivitiesPanel: () => null,
}));

vi.mock("./MobileMeAutomationPanels", () => ({
  MobileAutoUpdatePanel: () => null,
}));

vi.mock("./MobileMeNotificationsPanel", () => ({
  MobileNotificationsPanel: () => null,
}));

vi.mock("./MobileMeBestDistancePanel", () => ({
  MobileBestDistancePanel: () => null,
}));

vi.mock("./MobileMeProfilePanel", () => ({
  MobileProfilePanel: () => null,
}));

vi.mock("./MobileMeZonesPanel", () => ({
  MobileZonesPanel: () => null,
}));

vi.mock("./MobileMeAccountPanels", () => ({
  MobileNicknamePanel: () => null,
}));

describe("MobileMeMenu", () => {
  it("omits review automation from the mobile account menu while keeping other rows", () => {
    render(
      <MobileMeMenu
        open
        onOpenChange={vi.fn()}
        signingOut={false}
        onSignOut={vi.fn()}
        unreadCount={0}
      />,
    );

    expect(
      screen.getByRole("button", { name: "mobile.account.autoUpdate" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "mobile.account.connections" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "mobile.account.reviewAutomation" }),
    ).toBeNull();
  });
});
