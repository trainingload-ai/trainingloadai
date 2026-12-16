import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { authClient } from "@/lib/auth";
import { apiFetch } from "@/lib/api";
import { MobileNicknamePanel } from "./MobileMeAccountPanels";
import { MobileAutoUpdatePanel } from "./MobileMeAutomationPanels";
import { MobileBestDistancePanel } from "./MobileMeBestDistancePanel";

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string) => key,
}));
vi.mock("@/lib/auth", () => ({ authClient: { updateUser: vi.fn(async () => ({})) } }));
vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/public-demo/use-viewer-session", () => ({
  useViewerSession: () => ({ data: { user: { name: "Runner" } }, refetch: vi.fn() }),
}));
vi.mock("@/public-demo/public-demo-provider", () => ({ usePublicDemo: () => ({ active: false }) }));
vi.mock("@/i18n/navigation", () => ({
  Link: (props: React.ComponentProps<"a">) => <a {...props} />,
}));
vi.mock("@/api/use-pace", () => ({
  usePaceBestPerformance: () => ({
    data: [
      {
        topValues: {
          "800": Array.from({ length: 10 }, (_, index) => ({
            activityId: index < 9 ? index + 1 : undefined,
            timeSec: index + 120,
            paceSec: 150,
          })),
        },
      },
    ],
  }),
}));

it("keeps the primary nickname action near the hint and disables unchanged and pending submissions", async () => {
  const onSaved = vi.fn();
  render(<MobileNicknamePanel onSaved={onSaved} />);
  const button = screen.getByRole("button");
  const input = screen.getByRole("textbox");
  expect(button).toBeDisabled();
  expect(button).toHaveClass("h-12", "bg-primary", "text-primary-foreground");
  expect(button.parentElement).toHaveClass("gap-4");
  fireEvent.change(input, { target: { value: "Runner " } });
  expect(button).toBeDisabled();
  fireEvent.change(input, { target: { value: "Runner2" } });
  fireEvent.click(button);
  expect(button).toBeDisabled();
  expect(authClient.updateUser).toHaveBeenCalledWith({ name: "Runner2" });
  await waitFor(() => expect(onSaved).toHaveBeenCalled());
});

it("keeps all 800m rankings in block rows and opts out of global press scaling", () => {
  render(<MobileBestDistancePanel />);
  fireEvent.click(screen.getByText("800m"));
  const fourth = screen.getByText("#4").closest("a");
  expect(fourth).toHaveClass("block", "w-full", "active:bg-muted");
  expect(fourth).toHaveAttribute("data-tap-feedback", "false");
  expect(fourth).toHaveAttribute("href", "/activities/4");
  expect(screen.getByText("#10").closest("a")).toBeNull();
  expect(screen.getAllByText(/^#\d+$/)).toHaveLength(10);
});

it("replaces transparent sport select with a single-choice sheet and compact segmented controls in best distance", async () => {
  render(<MobileBestDistancePanel />);
  expect(screen.queryByRole("combobox")).toBeNull();
  const sportBtn = screen.getByRole("button", { name: "title · run" });
  expect(sportBtn).toHaveAttribute("aria-haspopup", "dialog");
  expect(sportBtn).toHaveClass("min-h-11");
  expect(screen.getByRole("button", { name: "byDistance" })).toHaveClass("h-7", "rounded-xs");
  expect(screen.getByRole("button", { name: "last60Days" })).toHaveClass("h-7", "rounded-xs");
  expect(screen.getByRole("button", { name: "800m" })).toHaveClass("h-7", "rounded-xs");

  fireEvent.click(sportBtn);
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.click(dialog.getByText("swim"));
  fireEvent.click(dialog.getByRole("button", { name: "save" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getByRole("button", { name: "title · swim" })).toBeVisible();
  expect(screen.getByRole("button", { name: "100m" })).toBeVisible();
});

it("makes the entire 58px auto-update row toggle the switch via associated label", async () => {
  const mockApi = vi.mocked(apiFetch);
  mockApi.mockImplementation(async (_url, init) =>
    init?.method === "PUT"
      ? { metric: "FTP", enabled: true }
      : [{ metric: "FTP", enabled: false }],
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MobileAutoUpdatePanel />
    </QueryClientProvider>,
  );

  const ftpText = await screen.findByText("FTP");
  const rowLabel = ftpText.closest("label");
  expect(rowLabel).not.toBeNull();
  expect(rowLabel).toHaveClass("min-h-[58px]");
  fireEvent.click(ftpText);
  await waitFor(() =>
    expect(mockApi).toHaveBeenCalledWith(
      "/users/auto-update-config",
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({ metric: "FTP", enabled: true }),
      }),
    ),
  );
});
