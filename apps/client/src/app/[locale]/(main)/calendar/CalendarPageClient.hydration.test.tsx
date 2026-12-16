import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { queryKeys } from "@/lib/query-keys";
import { CalendarPageClient } from "./CalendarPageClient";
import {
  CALENDAR_ACTIVE_PLAN_META_KEY,
  CALENDAR_DAY_MARKER_QUERY_KEY,
} from "./components/calendar-query-keys";

const { desktop, mobile, apiFetch } = vi.hoisted(() => ({
  desktop: Promise.withResolvers<void>(),
  mobile: Promise.withResolvers<void>(),
  apiFetch: vi.fn<(path: string) => Promise<unknown>>(),
}));

vi.mock("./components/CalendarMonthView", async (load) => {
  await desktop.promise;
  return load();
});
vi.mock("./components/MobileCalendarTimeline", async (load) => {
  await mobile.promise;
  return load();
});
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", () => ({ usePathname: () => "/calendar" }));
vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string) => key,
}));
vi.mock("@/components/coach-panel/CoachPanelProvider", () => ({
  useCoachPanel: () => ({ openWithPrompt: vi.fn() }),
}));
vi.mock("@/lib/api", async (load) => ({
  ...(await load<typeof import("@/lib/api")>()),
  apiFetch,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it.each([
  { width: 1440, chunk: desktop, ready: "[data-calendar-weekday-header]" },
  {
    width: 375,
    chunk: mobile,
    ready: '[data-testid="calendar-agenda-scroll"]',
  },
])(
  "keeps hydrated markers visible until the $width px view loads",
  async ({ width, chunk, ready }) => {
    vi.stubGlobal("innerWidth", width);
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
        unobserve() {}
      },
    );
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const pmc = Promise.withResolvers<unknown>();
    apiFetch.mockImplementation(async (path) =>
      path.startsWith("/pmc/data") ? pmc.promise : [],
    );
    const start = "2026-11-25";
    const end = "2027-01-11";
    client.setQueryData(CALENDAR_ACTIVE_PLAN_META_KEY, null);
    client.setQueryData(queryKeys.plans.scheduled(start, end), {
      inPlan: [],
      independent: [],
    });
    client.setQueryData(
      queryKeys.competitionEvents.range(start, end, "ALL_WITH_CANCELLED"),
      [],
    );
    client.setQueryData(
      queryKeys.activity.monthly(start, end, undefined, "startTime", "asc"),
      {
        activities: [],
        total: 0,
      },
    );
    client.setQueryData(
      [...CALENDAR_DAY_MARKER_QUERY_KEY, start, end],
      [{ id: "rest", type: "REST", date: "2026-12-14", note: "Recovery day" }],
    );
    const tree = (
      <QueryClientProvider client={client}>
        <div id="workspace-toolbar-slot" />
        <CalendarPageClient
          initialAnchorDate="2026-12-14"
          initialWindow={{ start, end }}
        />
      </QueryClientProvider>
    );
    const container = document.body.appendChild(document.createElement("div"));
    container.innerHTML = renderToString(tree);
    expect(screen.getByTestId("calendar-ssr-surface")).toHaveTextContent(
      "Recovery day",
    );
    render(tree, { container, hydrate: true });
    expect(screen.getByTestId("calendar-ssr-surface")).toHaveTextContent(
      "Recovery day",
    );
    expect(container.querySelector(ready)).toBeNull();
    expect(apiFetch).toHaveBeenCalledWith(
      "/pmc/data?startDate=2026-11-25&endDate=2027-01-11",
    );

    await act(async () => {
      chunk.resolve();
      await vi.dynamicImportSettled();
    });
    expect(container.querySelector(ready)).toBeInTheDocument();
    expect(screen.queryByTestId("calendar-ssr-surface")).toBeNull();
    if (width >= 1024) {
      expect(
        container.querySelector("#workspace-toolbar-slot"),
      ).toHaveTextContent("templates");
    }
    expect(
      apiFetch.mock.calls.filter(([path]) =>
        path.startsWith("/plans/calendar/day-markers"),
      ),
    ).toEqual([]);
    const cell = container.querySelector('[data-calendar-date="2026-12-14"]');
    if (width >= 1024) {
      expect(cell).toHaveTextContent("Recovery day");
      expect(cell).toHaveTextContent("--");
    }
    await act(async () => {
      pmc.resolve([{ date: "2026-12-14", value: 65 }]);
    });
    if (width >= 1024) {
      await waitFor(() => expect(cell).toHaveTextContent("65"));
      expect(container.querySelector('[data-calendar-date="2026-12-14"]')).toBe(
        cell,
      );
    }
    client.clear();
  },
  15_000,
);
