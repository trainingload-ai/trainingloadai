import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlanExecutionAdviceCard } from "./PlanExecutionAdviceCard";

const state = vi.hoisted(() => ({
  allowed: true,
  query: { data: undefined as { summary: string } | undefined, isLoading: true, isPending: true },
}));
const query = vi.hoisted(() => vi.fn());
vi.mock("@tanstack/react-query", () => ({ useQuery: (options: unknown) => { query(options); return state.query; } }));
vi.mock("next-intl", () => ({ useLocale: () => "en", useTranslations: () => (key: string) => key }));
vi.mock("@/api/ai-data-consent", () => ({ useAiDataConsent: () => ({ data: { granted: true }, isFetchedAfterMount: true }) }));
vi.mock("@/api/feature-access", () => ({ useFeatureAccess: () => ({ data: {} }), featureAllowed: () => state.allowed }));
vi.mock("@/hooks/use-device-timezone", () => ({ useDeviceTimezone: () => "Asia/Shanghai" }));
vi.mock("@deployment/managed-ui", () => ({ AccessGuardedLink: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a> }));

const props = {
  title: "Coach advice", askLabel: "Ask coach", askHref: "/coach", surface: "PLAN_SIDEBAR" as const,
  fallbackSummary: "Keep the session easy", planPresentation: { layout: "mobile" as const, planTitle: "Running plan", metrics: [{ label: "Current week", value: "1/12" }] },
};
beforeEach(() => { state.allowed = true; state.query = { data: undefined, isLoading: true, isPending: true }; query.mockClear(); });
afterEach(cleanup);

describe("PlanExecutionAdviceCard", () => {
  it("announces coach thinking while advice is being fetched and keeps the metrics visible", () => {
    render(<PlanExecutionAdviceCard {...props} />);
    expect(screen.getByRole("status")).toHaveTextContent("coachThinking");
    expect(screen.getByRole("heading", { name: "Coach advice · Running plan" })).toBeInTheDocument();
    expect(screen.getByText("1/12")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ask coach" })).toHaveAttribute("href", "/coach");
  });
  it("renders the returned advice after thinking finishes", () => {
    state.query = { data: { summary: "Run for 30 minutes" }, isLoading: false, isPending: false };
    render(<PlanExecutionAdviceCard {...props} />);
    expect(screen.getByText("Run for 30 minutes")).toBeInTheDocument();
    expect(screen.queryByRole("status")).toBeNull();
  });
  it("uses the fallback when access disables the query instead of staying in a pending state", () => {
    state.allowed = false;
    state.query = { data: undefined, isLoading: false, isPending: true };
    render(<PlanExecutionAdviceCard {...props} />);
    expect(query).toHaveBeenCalledWith(expect.objectContaining({ enabled: false }));
    expect(screen.getByText("Keep the session easy")).toBeInTheDocument();
    expect(screen.queryByText("coachThinking")).toBeNull();
  });

  it("hides the default Training Plan container subtitle in sidebar and mobile layouts", () => {
    state.query = { data: { summary: "Calendar is empty" }, isLoading: false, isPending: false };
    const { rerender } = render(
      <PlanExecutionAdviceCard
        {...props}
        planPresentation={{
          layout: "sidebar",
          planTitle: "Training Plan",
          metrics: [{ label: "Current week", value: "0/0" }],
        }}
      />,
    );
    expect(screen.getByText("Coach advice")).toBeInTheDocument();
    expect(screen.queryByText("Training Plan")).toBeNull();

    rerender(
      <PlanExecutionAdviceCard
        {...props}
        planPresentation={{
          layout: "mobile",
          planTitle: "Training Plan",
          metrics: [{ label: "Current week", value: "0/0" }],
        }}
      />,
    );
    expect(screen.getByRole("heading", { name: "Coach advice" })).toBeInTheDocument();
    expect(screen.queryByText(/Training Plan/)).toBeNull();
  });
});
