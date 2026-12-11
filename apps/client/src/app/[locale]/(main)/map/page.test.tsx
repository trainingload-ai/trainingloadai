import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import MapPage from "./page";

const setPageTitleMock = vi.hoisted(() => vi.fn());
const setMapTimeMock = vi.hoisted(() => vi.fn());
const setMapSportTypeMock = vi.hoisted(() => vi.fn());
const subHeaderPropsSpy = vi.hoisted(() => vi.fn());

vi.mock("next-intl", () => ({
  useTranslations: (namespace: string) => (key: string) =>
    `${namespace}.${key}`,
}));

vi.mock("next/dynamic", () => ({
  default: () =>
    function MockMapBoxMap({ interactive }: { interactive?: boolean }) {
      return (
        <div
          data-testid="activity-map"
          data-interactive={interactive ? "true" : "false"}
        />
      );
    },
}));

vi.mock("@/hooks/useSetPageTitle", () => ({
  useSetPageTitle: setPageTitleMock,
}));

vi.mock("@/lib/store", () => ({
  useStore: () => ({
    mapFilters: {
      time: { mode: "all" },
      selectedSportType: "all",
    },
    setMapTime: setMapTimeMock,
    setMapSportType: setMapSportTypeMock,
  }),
}));

vi.mock("@/components/SubHeader/SubHeader", () => ({
  SubHeader: (props: Record<string, unknown>) => {
    subHeaderPropsSpy(props);
    return <div data-testid="map-filters" />;
  },
}));

describe("MapPage", () => {
  beforeEach(() => {
    setPageTitleMock.mockReset();
    setMapTimeMock.mockReset();
    setMapSportTypeMock.mockReset();
    subHeaderPropsSpy.mockReset();
  });

  it("renders the interactive activity map and filters without the retired saved-routes button", () => {
    const { container } = render(<MapPage />);

    expect(setPageTitleMock).toHaveBeenCalledWith("MapPage.title");
    expect(screen.getByTestId("activity-map")).toHaveAttribute(
      "data-interactive",
      "true",
    );
    expect(screen.getByTestId("map-filters")).toBeInTheDocument();
    expect(subHeaderPropsSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        time: { mode: "all" },
        setTime: setMapTimeMock,
        selectedSportType: "all",
        setSportType: setMapSportTypeMock,
        exclude: ["nav"],
      }),
    );

    expect(screen.queryByRole("link")).toBeNull();
    expect(container.querySelector('a[href*="/routes"]')).toBeNull();
    expect(container.textContent).not.toMatch(/RoutesPage|我的路线/i);
  });
});
