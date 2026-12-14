import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ThirdPartyConnectionCard } from "./third-party-connection-card";
import {
  GarminIcon,
  LiftosaurIcon,
  SuuntoIcon,
} from "@/components/icons/third-party-provider-logo";

describe("ThirdPartyConnectionCard", () => {
  it("renders rounded square app icon and visible platform name in grid layout", () => {
    const { container } = render(
      <ThirdPartyConnectionCard
        provider="suunto"
        name="Suunto"
        description="Sync outdoor activities"
        icon={SuuntoIcon}
        badgeLabel="Beta"
        actionLabel="Connect Suunto"
        onAction={vi.fn()}
      />,
    );

    const logo = container.querySelector('[data-provider-logo="suunto"] img');
    expect(logo?.getAttribute("src")).toBe("/logo/providers/suunto.png");
    expect(screen.getByText("Suunto")).toBeVisible();
    expect(screen.getByText("Suunto").className).not.toContain("sr-only");
    expect(screen.getByText("Beta")).toBeVisible();
  });

  it("renders rounded square app icon and visible platform name in row layout", () => {
    const { container } = render(
      <ThirdPartyConnectionCard
        layout="row"
        provider="garmin"
        name="Garmin"
        description="Sync Garmin activities"
        icon={GarminIcon}
        connected
        connectedLabel="Connected"
        actionLabel="Open settings"
        onAction={vi.fn()}
      />,
    );

    const logo = container.querySelector('[data-provider-logo="garmin"] img');
    expect(logo?.getAttribute("src")).toBe("/logo/providers/garmin.png");
    expect(screen.getByText("Garmin")).toBeVisible();
    expect(screen.getByRole("status", { name: "Connected" })).toBeVisible();
  });

  it("renders custom Liftosaur SVG app icon cleanly", () => {
    const { container } = render(
      <ThirdPartyConnectionCard
        provider="liftosaur"
        name="Liftosaur"
        description="Sync strength sessions"
        icon={LiftosaurIcon}
        actionLabel="Connect Liftosaur"
        onAction={vi.fn()}
      />,
    );

    const logo = container.querySelector('[data-provider-logo="liftosaur"] img');
    expect(logo?.getAttribute("src")).toBe("/logo/providers/liftosaur.svg");
    expect(screen.getByText("Liftosaur")).toBeVisible();
  });
});
