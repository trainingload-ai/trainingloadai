import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { authClient } from "@/lib/auth";
import { MobileNicknamePanel } from "./MobileMeAccountPanels";
import { MobileBestDistancePanel } from "./MobileMeBestDistancePanel";

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string) => key,
}));
vi.mock("@/lib/auth", () => ({ authClient: { updateUser: vi.fn(async () => ({})) } }));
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
