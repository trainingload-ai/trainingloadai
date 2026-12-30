import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  THIRD_PARTY_PROVIDER_LOGOS,
  ThirdPartyProviderLogo,
  getThirdPartyProviderDisplayName,
  normalizeThirdPartyProviderLogoKey,
  type ThirdPartyProviderLogoKey,
} from "./third-party-provider-logo";

describe("ThirdPartyProviderLogo", () => {
  const allProviders = Object.keys(
    THIRD_PARTY_PROVIDER_LOGOS,
  ) as ThirdPartyProviderLogoKey[];

  it.each(allProviders)(
    "renders the official rounded-square app icon for %s",
    (provider) => {
      const { container } = render(
        <ThirdPartyProviderLogo provider={provider} size="lg" showName />,
      );

      const frame = container.querySelector(`[data-provider-logo="${provider}"]`);
      expect(frame).not.toBeNull();
      expect(frame?.className).toContain("size-8");
      expect(frame?.className).toContain("rounded-control");

      const img = frame?.querySelector("img");
      expect(img).not.toBeNull();
      expect(img?.getAttribute("src")).toBe(
        THIRD_PARTY_PROVIDER_LOGOS[provider].src,
      );
      expect(img?.className).toContain("object-cover");

      const ringOverlay = frame?.querySelector("span[aria-hidden='true']");
      expect(ringOverlay?.className).toContain("ring-foreground/10");

      expect(
        screen.getByText(THIRD_PARTY_PROVIDER_LOGOS[provider].name),
      ).toBeVisible();
    },
  );

  it("normalizes provider aliases consistently", () => {
    expect(normalizeThirdPartyProviderLogoKey("garmin_china")).toBe("garmin");
    expect(normalizeThirdPartyProviderLogoKey("GARMIN")).toBe("garmin");
    expect(normalizeThirdPartyProviderLogoKey("intervals.icu")).toBe(
      "intervals_icu",
    );
    expect(normalizeThirdPartyProviderLogoKey("intervals-icu")).toBe(
      "intervals_icu",
    );
    expect(normalizeThirdPartyProviderLogoKey("APPLE_HEALTH")).toBe(
      "apple_health",
    );
    expect(normalizeThirdPartyProviderLogoKey("healthkit")).toBe(
      "apple_health",
    );
    expect(normalizeThirdPartyProviderLogoKey("Liftosaur")).toBe("liftosaur");
    expect(normalizeThirdPartyProviderLogoKey("Hevy")).toBe("hevy");
    expect(normalizeThirdPartyProviderLogoKey("LYFTA")).toBe("lyfta");
    expect(normalizeThirdPartyProviderLogoKey("manual")).toBeNull();

    expect(getThirdPartyProviderDisplayName("apple_health")).toBe(
      "Apple Health",
    );
    expect(getThirdPartyProviderDisplayName("liftosaur")).toBe("Liftosaur");
    expect(getThirdPartyProviderDisplayName("hevy")).toBe("Hevy");
    expect(getThirdPartyProviderDisplayName("lyfta")).toBe("Lyfta");
  });

  it("applies muted grayscale styling when requested and returns null for unknown providers", () => {
    const { container, rerender } = render(
      <ThirdPartyProviderLogo provider="wahoo" size="sm" muted />,
    );
    const img = container.querySelector("img");
    expect(img?.className).toContain("grayscale");
    expect(img?.className).toContain("opacity-50");

    rerender(<ThirdPartyProviderLogo provider="unknown_source" />);
    expect(container.firstChild).toBeNull();
  });
});
