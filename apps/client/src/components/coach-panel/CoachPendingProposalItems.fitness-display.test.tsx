import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import enMessages from "../../../../../packages/messages/client-core/en.json";
import type { CoachPendingEntityProposal } from "@shared/coach-pending-proposal";
import {
  CoachPendingProposalList,
  formatMetricNumber,
} from "./CoachPendingProposalItems";
import { shouldOfferCoachModelSwitch } from "@/app/[locale]/(main)/ai-coach/coach-turn-error-model";

describe("I-21A & I-22A: CoachPendingProposalItems unified metric display & turn-error model switch", () => {
  it("formats all fitness metric types cleanly without raw 16-digit floats or legacy TP.value2", () => {
    expect(
      formatMetricNumber(
        3.421978881420077,
        292.2285714355469,
        "m/s",
        "TP",
        null,
        { sportType: "RUN" },
      ),
    ).toBe("4:52/km");
    expect(
      formatMetricNumber(3.5714, null, "m/s", "TP", null, { sportType: "RUN" }),
    ).toBe("4:40/km");
    expect(
      formatMetricNumber(3.5714, null, "m/s", "TP", null, {
        sportType: "RUN",
        unitSystem: "IMPERIAL",
      }),
    ).toBe("7:31/mi");
    expect(
      formatMetricNumber(1.0, null, "m/s", "TP", null, { sportType: "SWIM" }),
    ).toBe("1:40/100m");
    expect(
      formatMetricNumber(3.6363636, 180.4, "m/s", "CS", "m", {
        sportType: "RUN",
      }),
    ).toBe("4:35/km (D' 180 m)");
    expect(
      formatMetricNumber(54.123456789, null, "ml/kg/min", "VO2_MAX"),
    ).toBe("54.1 ml/kg/min");
    expect(formatMetricNumber(168.4, null, "bpm", "LTHR")).toBe("168 bpm");
    expect(formatMetricNumber(265.2, 18500, "W", "CP", "J")).toBe(
      "265 W (W' 18.5 kJ)",
    );
    expect(formatMetricNumber(18500, null, "J", "W_PRIME")).toBe("18.5 kJ");
  });

  it("renders RUN TP pending proposal card as 4:52/km → 4:40/km with zero 16-digit decimals", () => {
    const tpProposal: CoachPendingEntityProposal = {
      id: "prop-tp-u4d85",
      category: "metrics",
      decisionType: "ENTITY_FITNESS_METRIC_MUTATION",
      state: "PROPOSED",
      summary: "RUN TP: 4:52/km → 4:40/km (2026-12-27)",
      payload: {
        kind: "fitness_metric_mutation",
        action: "UPSERT",
        metricType: "TP",
        sportType: "RUN",
        effectiveDate: "2026-12-27",
        value: 3.5714,
        previousValue: 3.421978881420077,
        previousValue2: 292.2285714355469,
        unit: "m/s",
        unit2: null,
        zoneImpact: "pace_zones",
      },
      createdAt: "2026-12-27T10:00:00.000Z",
    };

    const { container } = render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <CoachPendingProposalList
          proposals={[tpProposal]}
          onWithdraw={vi.fn()}
        />
      </NextIntlClientProvider>,
    );

    expect(
      screen.getByText(/TP \(RUN\) · 4:52\/km → 4:40\/km/),
    ).toBeInTheDocument();
    expect(container.textContent).not.toContain("3.421978881420077");
    expect(container.textContent).not.toContain("292.228");
  });

  it("does not offer model switch on step_budget_exhausted", () => {
    expect(
      shouldOfferCoachModelSwitch({ code: "step_budget_exhausted" }),
    ).toBe(false);
    expect(shouldOfferCoachModelSwitch({ code: "model_unavailable" })).toBe(
      true,
    );
  });
});
