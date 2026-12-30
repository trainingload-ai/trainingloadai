import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ActivitiesMiniMap } from "./ActivitiesMiniMap";

const hookState = vi.hoisted(() => ({
  isMapConfigLoading: false,
  isMapUnavailable: false,
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock("next-themes", () => ({
  useTheme: () => ({ resolvedTheme: "light" }),
}));

vi.mock("@/api/useActivitiesLayer", () => ({
  useActivitiesLayer: () => ({
    data: { maps: [{ hashId: "a1", polyline: "abc" }] },
    isLoading: false,
  }),
}));

vi.mock("../map/MapBoxMap/hooks/useMapInitialization", () => ({
  useMapInitialization: () => hookState,
}));

describe("ActivitiesMiniMap", () => {
  beforeEach(() => {
    hookState.isMapConfigLoading = false;
    hookState.isMapUnavailable = false;
  });

  it("renders a quiet localized static fallback when WebGL2 is unavailable", () => {
    hookState.isMapUnavailable = true;

    render(<ActivitiesMiniMap />);

    expect(screen.getByTestId("map-webgl-unavailable-mini")).toBeVisible();
    expect(screen.getByText("webglUnavailableTitle")).toBeVisible();
    expect(screen.getByText("webglUnavailableDescription")).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
