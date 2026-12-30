import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import MapBoxMap from "./MapBoxMap";

const hookState = vi.hoisted(() => ({
  posterModal: null,
  isMapConfigLoading: false,
  isMapUnavailable: false,
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock("next-themes", () => ({
  useTheme: () => ({ resolvedTheme: "light" }),
}));

vi.mock("@/lib/store", () => ({
  useStore: () => ({
    mapFilters: {
      time: { mode: "all" },
      selectedSportType: "all",
    },
  }),
}));

vi.mock("@/api/useActivitiesLayer", () => ({
  useActivitiesLayer: () => ({
    data: { maps: [] },
    isLoading: false,
  }),
}));

vi.mock("./hooks/useMapInitialization", () => ({
  useMapInitialization: () => hookState,
}));

describe("/map MapBoxMap", () => {
  beforeEach(() => {
    hookState.isMapConfigLoading = false;
    hookState.isMapUnavailable = false;
  });

  it("renders a centered localized fallback without a retry button when WebGL2 is unavailable", () => {
    hookState.isMapUnavailable = true;

    render(<MapBoxMap interactive />);

    expect(screen.getByTestId("map-webgl-unavailable-full")).toBeVisible();
    expect(screen.getByText("webglUnavailableTitle")).toBeVisible();
    expect(screen.getByText("webglUnavailableDescription")).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
