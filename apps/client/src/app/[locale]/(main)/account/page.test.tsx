import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import AccountPage from "./page";

vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key,
}));

vi.mock("@/components/layout/MainScrollPageShell", () => ({
  MainScrollPageShell: ({ children }: { children: React.ReactNode }) => (
    <main>{children}</main>
  ),
}));

vi.mock("./AccountPageTitle", () => ({
  AccountPageTitle: () => null,
}));

vi.mock("./component/AccountInner", () => ({
  AccountInner: () => <section data-testid="account-inner" />,
}));

vi.mock("@deployment/managed-ui", () => ({
  AccountDeploymentSettings: () => (
    <section data-testid="account-deployment-settings" />
  ),
}));

vi.mock("./component/UserProfile", () => ({
  UserProfileComponent: () => <div data-testid="user-profile" />,
}));

vi.mock("./component/AutoUpdateSettings", () => ({
  AutoUpdateSettings: () => <section data-testid="auto-update-settings" />,
}));

vi.mock("./component/AccountPrivacyDataLinks", () => ({
  AccountPrivacyDataLinks: () => (
    <section data-testid="account-privacy-data-links" />
  ),
}));

vi.mock("./component/DeferredAccountSections", () => ({
  DeferredZoneSettings: () => <div data-testid="zone-settings" />,
  DeferredThirdPartyConnections: () => (
    <div data-testid="third-party-connections" />
  ),
  DeferredAccountDeleteSection: () => (
    <div data-testid="account-delete-section" />
  ),
}));

describe("AccountPage", () => {
  it("renders standard account sections without review automation", async () => {
    const { container } = render(await AccountPage());

    expect(screen.getByTestId("account-inner")).toBeInTheDocument();
    expect(screen.getByTestId("account-deployment-settings")).toBeInTheDocument();
    expect(screen.getByTestId("user-profile")).toBeInTheDocument();
    expect(screen.getByTestId("auto-update-settings")).toBeInTheDocument();
    expect(screen.getByTestId("zone-settings")).toBeInTheDocument();
    expect(screen.getByTestId("third-party-connections")).toBeInTheDocument();
    expect(screen.getByTestId("account-privacy-data-links")).toBeInTheDocument();
    expect(screen.getByTestId("account-delete-section")).toBeInTheDocument();

    expect(container.textContent).not.toMatch(/reviewAutomation|athleteState/i);
    expect(screen.queryByRole("switch")).toBeNull();
  });
});
