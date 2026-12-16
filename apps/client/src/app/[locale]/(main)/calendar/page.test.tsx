import { PassThrough } from "node:stream";
import { once } from "node:events";
import { renderToPipeableStream, renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import CalendarLoading from "./loading";
import CalendarPage from "./page";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "zh" }));
vi.mock("@/server/calendar-server", () => ({
  prefetchCalendarServerState: () => new Promise(() => {}),
}));
vi.mock("./CalendarPageClient", () => ({ CalendarPageClient: () => null }));

it("streams the same calendar skeleton while the page awaits its data", async () => {
  const page = await CalendarPage({ searchParams: Promise.resolve({}) });
  const output = new PassThrough();
  const stream = renderToPipeableStream(
    <QueryClientProvider client={new QueryClient()}>
      <main>{page}</main>
    </QueryClientProvider>,
    { onError: () => {} },
  );
  try {
    stream.pipe(output);
    await once(output, "readable");
    const shell = output.read().toString();
    const skeleton = renderToStaticMarkup(<CalendarLoading />);
    expect(skeleton).toContain("grid-cols-7");
    expect(shell).toContain(skeleton);
  } finally {
    stream.abort();
    output.destroy();
  }
});
