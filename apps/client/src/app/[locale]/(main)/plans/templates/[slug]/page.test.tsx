import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../../../../../../../../packages/messages/client-core/en.json";
import type { PlanTemplateDetail } from "@/api/plan-templates";
import { clearPendingTemplateImportAttempts } from "@/lib/plan-write-attempt";
import PlanTemplateDetailPage from "./page";

const getPlanTemplateMock = vi.fn();
const getPlanTemplateRecommendationMock = vi.fn();
const createPlanTemplatePreviewMock = vi.fn();
const instantiatePlanTemplateMock = vi.fn();
const routerPushMock = vi.fn();
const viewerSessionState = { userId: "user-a" as string | undefined };

vi.mock("next/navigation", () => ({
  useParams: () => ({ slug: "first-5k" }),
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }: Record<string, unknown>) => (
    <a href={String(href ?? "#")} {...props}>
      {children as React.ReactNode}
    </a>
  ),
  useRouter: () => ({ push: routerPushMock, replace: vi.fn() }),
}));

vi.mock("@/public-demo/use-viewer-session", () => ({
  useViewerSession: () => ({
    data: viewerSessionState.userId
      ? { user: { id: viewerSessionState.userId } }
      : null,
    isPending: false,
  }),
}));

vi.mock("@/public-demo/public-demo-provider", () => ({
  usePublicDemo: () => ({ active: false }),
}));

vi.mock("@/api/feature-access", () => ({
  featureAllowed: () => true,
  useFeatureAccess: () => ({ data: undefined, isLoading: false }),
}));

vi.mock("@/api/competition-events", () => ({
  getCompetitionEvents: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/lib/query-invalidation", () => ({
  invalidateAfterPlanMutation: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/api/plan-templates", () => ({
  getPlanTemplate: (...args: unknown[]) => getPlanTemplateMock(...args),
  getPlanTemplateRecommendation: (...args: unknown[]) =>
    getPlanTemplateRecommendationMock(...args),
  createPlanTemplatePreview: (...args: unknown[]) =>
    createPlanTemplatePreviewMock(...args),
  instantiatePlanTemplate: (...args: unknown[]) =>
    instantiatePlanTemplateMock(...args),
}));

const TEMPLATE_DETAIL: PlanTemplateDetail = {
  key: "first-5k",
  version: "1",
  slug: "first-5k",
  goal: "5K",
  outcome: "FINISH",
  methodId: null,
  copyVersion: "1",
  publicExample: null,
  capabilityRequirements: [],
  intensityMode: "RPE_WITH_OPTIONAL_PERSONAL_PACE",
  contentHash: "hash-first-5k",
  title: "First 5K",
  description: "Build up to 5K",
  eligibility: "Can walk 30 minutes comfortably",
  promise: "Finish 5K in 8 weeks",
  periodWeeks: 8,
  trainingDaysPerWeek: 3,
  variantId: "8w",
  availableVariants: [{ id: "8w", periodWeeks: 8 }],
  coachFlow: {
    runtimeAiCalled: false,
    aiTokensConsumed: false,
    title: "Coach Flow",
    summary: "Track and adjust",
    stages: [],
  },
  weeks: [],
};

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <NextIntlClientProvider locale="en" messages={enMessages}>
      <QueryClientProvider client={queryClient}>
        <PlanTemplateDetailPage />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  clearPendingTemplateImportAttempts();
  viewerSessionState.userId = "user-a";
  vi.clearAllMocks();
});

describe("PlanTemplateDetailPage accountScope isolation (A-P2-1 / ST-3)", () => {
  it("passes current user.id as accountScope so switching accounts in the same tab never replays the previous account's previewToken", async () => {
    getPlanTemplateMock.mockResolvedValue({
      template: TEMPLATE_DETAIL,
      capability: null,
    });
    getPlanTemplateRecommendationMock.mockResolvedValue({
      recommendation: null,
      alternatives: [],
      options: [],
    });
    createPlanTemplatePreviewMock
      .mockResolvedValueOnce({
        previewToken: "tok_page_user_a",
        startDate: "2026-12-21",
        calendar: [{ date: "2026-12-22" }],
      })
      .mockResolvedValueOnce({
        previewToken: "tok_page_user_b",
        startDate: "2026-12-21",
        calendar: [{ date: "2026-12-22" }],
      });
    instantiatePlanTemplateMock
      .mockRejectedValueOnce(new Error("Timeout for user A"))
      .mockResolvedValueOnce({
        plan: { id: "plan-b", title: "Primary", status: "ACTIVE" },
        reused: false,
      });

    // Account A triggers import and fails after storing previewToken.
    viewerSessionState.userId = "user-a";
    const firstRender = renderPage();
    const createBtnA = await screen.findByRole("button", {
      name: enMessages.PlanTemplateDetail.createDraft,
    });
    fireEvent.click(createBtnA);

    await waitFor(() => {
      expect(instantiatePlanTemplateMock).toHaveBeenCalledWith(
        "first-5k",
        "tok_page_user_a",
      );
    });
    firstRender.unmount();

    // Switch to Account B in the same tab -> must create a fresh previewToken for Account B.
    viewerSessionState.userId = "user-b";
    renderPage();
    const createBtnB = await screen.findByRole("button", {
      name: enMessages.PlanTemplateDetail.createDraft,
    });
    fireEvent.click(createBtnB);

    await waitFor(() => {
      expect(createPlanTemplatePreviewMock).toHaveBeenCalledTimes(2);
      expect(instantiatePlanTemplateMock).toHaveBeenNthCalledWith(
        2,
        "first-5k",
        "tok_page_user_b",
      );
      expect(routerPushMock).toHaveBeenCalledWith("/calendar?date=2026-12-22");
    });
  });
});
