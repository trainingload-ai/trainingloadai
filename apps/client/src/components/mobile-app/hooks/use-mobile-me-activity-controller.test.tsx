import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { clearActivityFeedCaches } from "@/api/v2-activities";
import { apiFetch } from "@/lib/api";
import { queryKeys } from "@/lib/query-keys";
import {
  MobileMeActivityProvider,
  useMobileMeActivityController,
} from "./use-mobile-me-activity-controller";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/hooks/use-mobile", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/use-mobile")>()),
  useMobileViewport: () => true,
}));
vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  apiFetch: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

function Dashboard() {
  const { feedItems, overviewItems, requestDelete, setWeeks } = useMobileMeActivityController();
  return (
    <>
      <output>
        {feedItems.length}/{overviewItems.length}
      </output>
      <button onClick={() => requestDelete(feedItems[0])}>remove</button>
      <button onClick={() => setWeeks(4)}>four</button>
      <button onClick={() => setWeeks(8)}>eight</button>
    </>
  );
}

afterEach(() => {
  clearActivityFeedCaches();
  vi.unstubAllGlobals();
});

it("keeps failed deletes retryable, then bypasses the 8s feed cache for both page sizes and other filters", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(queryKeys.plans.active(), {});
  let items = [{ id: 1, hashId: "one", title: "Run" }];
  const get = vi.fn(async () => Response.json({ items, nextPage: null }));
  vi.stubGlobal("fetch", get);
  vi.mocked(apiFetch)
    .mockResolvedValueOnce(false)
    .mockImplementationOnce(async () => {
      items = [];
      return true;
    });
  render(
    <QueryClientProvider client={client}>
      <MobileMeActivityProvider>
        <Dashboard />
      </MobileMeActivityProvider>
    </QueryClientProvider>,
  );
  await screen.findByText("1/1");
  fireEvent.click(screen.getByText("eight"));
  await screen.findByText("1/1");
  expect(get).toHaveBeenCalledTimes(4);
  fireEvent.click(screen.getByText("remove"));
  const confirm = await screen.findByRole("button", { name: "delete" });
  const cancel = screen.getByRole("button", { name: "cancel" });
  expect(confirm.parentElement).toHaveClass("grid-cols-2");
  expect(cancel).toHaveClass("h-10");
  expect(confirm).toHaveClass("h-10", "bg-destructive", "text-destructive-foreground");
  fireEvent.click(confirm);
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith("deleteFailed"));
  expect(screen.getByText("1/1")).toBeInTheDocument();
  fireEvent.click(confirm);
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith("deleted"));
  expect(get).toHaveBeenCalledTimes(6);
  expect(confirm).toHaveClass("bg-destructive", "text-destructive-foreground");
  expect(client.getQueryState(queryKeys.plans.active())?.isInvalidated).toBe(true);
  await screen.findByText("0/0");
  fireEvent.click(screen.getByText("four"));
  expect(screen.queryByText("1/1")).toBeNull();
  await waitFor(() => expect(get).toHaveBeenCalledTimes(8));
  expect(screen.getByText("0/0")).toBeInTheDocument();
});
