import { describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { mapBodyMetricRows } from "./user-profile-metric-model";
import { BodyMetricTypes } from "@/api/settings";
import { invalidateAfterCoachActionUndo } from "@/lib/query-invalidation";

describe("Codex Batch 3B — Monthly Baseline Client (MB02, MB11)", () => {
  it("MB02: marks SYSTEM_CALCULATED and SYSTEM_IMPORTED body metrics as read-only and preserves localEffectiveDate", () => {
    const rows = mapBodyMetricRows({
      type: BodyMetricTypes.WEIGHT,
      data: [
        {
          effectiveDate: "2026-11-30T19:15:00.000Z",
          localEffectiveDate: "2026-12-01",
          value: "72",
          editable: false,
          sourceInfo: { changeSource: "SYSTEM_CALCULATED" },
        },
        {
          effectiveDate: "2026-11-01T00:00:00.000Z",
          value: "70",
          sourceInfo: { changeSource: "USER_MANUAL" },
        },
        {
          effectiveDate: "2026-10-15T00:00:00.000Z",
          value: "71",
          sourceInfo: { changeSource: "SYSTEM_IMPORTED" },
        },
      ],
    });

    expect(rows[0]).toMatchObject({
      effectiveDate: "2026-12-01",
      value: "72",
      editable: false,
    });
    expect(rows[1]).toMatchObject({
      effectiveDate: "2026-11-01",
      value: "70",
      editable: true,
    });
    expect(rows[2]).toMatchObject({
      effectiveDate: "2026-10-15",
      value: "71",
      editable: false,
    });
  });

  it("MB11: invalidates threshold-historical-max and metric-history-weight on body metric coach undo/update", async () => {
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, "invalidateQueries");
    await invalidateAfterCoachActionUndo(qc, "USER_BODY_METRIC_UPDATE");

    const keys = spy.mock.calls.map(
      (call) => (call[0] as { queryKey?: unknown[] })?.queryKey,
    );
    expect(keys).toContainEqual(["threshold-historical-max"]);
    expect(keys).toContainEqual(["metric-history-weight"]);
    expect(keys).toContainEqual(["health-data"]);
  });
});
