import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../../../../packages/messages/client-core/en.json";
import type { CoachPendingEntityProposal } from "@shared/coach-pending-proposal";
import {
  CoachLocalPreviewContext,
  type CoachLocalPreviewTarget,
} from "@/app/[locale]/(main)/ai-coach/coach-preview-panel";
import { CoachPendingChangesBar } from "./CoachPendingChangesBar";

const mocks = vi.hoisted(() => ({
  fetchPendingEntityProposals: vi.fn<() => Promise<CoachPendingEntityProposal[]>>(),
  confirmPendingEntityProposals: vi.fn(),
  discardPendingEntityProposals: vi.fn(),
  withdrawPendingEntityProposal: vi.fn(),
}));

vi.mock("@/api/ai-coach", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/ai-coach")>();
  return {
    ...actual,
    fetchPendingCourseChanges: vi.fn().mockResolvedValue([]),
    fetchPendingEntityProposals: () => mocks.fetchPendingEntityProposals(),
    confirmPendingEntityProposals: (ids?: string[]) =>
      mocks.confirmPendingEntityProposals(ids),
    discardPendingEntityProposals: (ids?: string[]) =>
      mocks.discardPendingEntityProposals(ids),
    withdrawPendingEntityProposal: (id: string) =>
      mocks.withdrawPendingEntityProposal(id),
  };
});

vi.mock("@/api/calendar-working-draft", () => ({
  listCalendarWorkingDrafts: vi.fn().mockResolvedValue([]),
  getCalendarWorkingDraft: vi.fn().mockResolvedValue(null),
  beginCalendarWorkingDraft: vi.fn(),
  writeCalendarWorkingDraft: vi.fn(),
}));

vi.mock("@/app/[locale]/(main)/calendar/components/use-independent-calendar-drafts", () => ({
  useIndependentCalendarDrafts: () => ({
    data: [],
    isError: false,
    refetch: vi.fn(),
  }),
}));

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const SAMPLE_PROPOSALS: CoachPendingEntityProposal[] = [
  {
    id: "prop-metric-1",
    category: "metrics",
    decisionType: "ENTITY_FITNESS_METRIC_MUTATION",
    state: "PROPOSED",
    summary: "Update FTP to 285 W",
    payload: {
      kind: "fitness_metric_mutation",
      action: "UPSERT",
      metricType: "FTP",
      sportType: "CYCLING",
      effectiveDate: "2026-12-09",
      value: 285,
      previousValue: 270,
      unit: "W",
      zoneImpact: "Recalculates cycling power zones and TSS.",
    },
    createdAt: "2026-12-09T10:00:00.000Z",
  },
  {
    id: "prop-memory-1",
    category: "memory",
    decisionType: "ENTITY_ATHLETE_MEMORY_UPDATE",
    state: "PROPOSED",
    summary: "Record mild left knee soreness",
    payload: {
      kind: "athlete_memory_update",
      operation: "UPDATE",
      summary: "Record mild left knee soreness",
      section: "Injury & Constraints",
      expectedDocumentVersion: 4,
      beforeMarkdown: "# Athlete\n- Healthy",
      afterMarkdown: "# Athlete\n- Mild left knee soreness on stairs",
      removedLines: ["- Healthy"],
      addedLines: ["- Mild left knee soreness on stairs"],
    },
    createdAt: "2026-12-09T10:01:00.000Z",
  },
  {
    id: "prop-comp-1",
    category: "competitions",
    decisionType: "ENTITY_COMPETITION_EVENT_MUTATION",
    state: "PROPOSED",
    summary: "Create Spring Half Marathon",
    payload: {
      kind: "competition_event_mutation",
      action: "CREATE",
      title: "Spring Half Marathon",
      sportType: "RUN",
      startDate: "2027-04-12",
      importance: "HIGH",
    },
    createdAt: "2026-12-09T10:02:00.000Z",
  },
];

function renderBar(
  openLocal?: (
    id: string,
    title: string,
    content: React.ReactNode,
    target?: CoachLocalPreviewTarget,
  ) => void,
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <NextIntlClientProvider locale="en" messages={enMessages}>
      <QueryClientProvider client={client}>
        <CoachLocalPreviewContext.Provider value={openLocal ?? null}>
          <CoachPendingChangesBar enabled />
        </CoachLocalPreviewContext.Provider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

describe("CoachPendingChangesBar grouped entity proposals (G7 + G10)", () => {
  it("groups multiple pending categories inside the single anchored bar, supports inspect + single withdraw + batch confirm", async () => {
    mocks.fetchPendingEntityProposals.mockResolvedValue(SAMPLE_PROPOSALS);
    mocks.withdrawPendingEntityProposal.mockResolvedValue({ withdrawn: true });
    mocks.confirmPendingEntityProposals.mockResolvedValue({
      appliedIds: SAMPLE_PROPOSALS.map((p) => p.id),
      failed: [],
    });
    const openLocal = vi.fn();

    renderBar(openLocal);

    const summaryBtn = await screen.findByRole("button", {
      name: /Pending changes \(3\)/i,
    });
    fireEvent.click(summaryBtn);

    // Verify all 3 category group headings appear because groups.length > 1
    expect(screen.getByText("Fitness metrics (1)")).toBeTruthy();
    expect(screen.getByText("Competitions (1)")).toBeTruthy();
    expect(screen.getByText("Memory (1)")).toBeTruthy();

    // Clicking Memory row invokes openLocal with athlete_memory target
    fireEvent.click(
      screen.getByRole("button", { name: /^Update Record mild left knee soreness/i }),
    );
    expect(openLocal).toHaveBeenCalledWith(
      "pending-proposal:prop-memory-1",
      "Memory",
      expect.anything(),
      { kind: "athlete_memory" },
    );

    // Single-item withdraw calls DELETE for just that proposal
    fireEvent.click(
      screen.getByRole("button", { name: /Undo this change · Spring Half Marathon/i }),
    );
    await waitFor(() => {
      expect(mocks.withdrawPendingEntityProposal).toHaveBeenCalledWith(
        "prop-comp-1",
      );
    });

    // Batch confirm sends all proposal IDs via UI button click
    fireEvent.click(screen.getByRole("button", { name: /Confirm changes/i }));
    await waitFor(() => {
      expect(mocks.confirmPendingEntityProposals).toHaveBeenCalledWith([
        "prop-metric-1",
        "prop-memory-1",
        "prop-comp-1",
      ]);
    });
  });
});
