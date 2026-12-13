import { describe, expect, it } from "vitest";
import {
  ActivityProcessingStatus,
  type ImportBatchItem,
  type ImportBatchSummary,
} from "@/api/activities";
import {
  getImportBatchActivityProgress,
  getImportPipelinePollIntervalMs,
  hasImportItemFailure,
  isImportPipelineSettled,
  isImportPipelineSuccessful,
  resolveImportItemDisplayStatus,
} from "./import-batch-progress-model";

function batch(
  overrides: Partial<ImportBatchSummary> = {},
): ImportBatchSummary {
  return {
    id: "batch-1",
    sourceKind: "FILE",
    status: "COMPLETED",
    totalCount: 73,
    successCount: 73,
    failedCount: 0,
    skippedCount: 0,
    isFirstActivityImport: true,
    createdAt: "2026-11-05T09:00:00.000Z",
    updatedAt: "2026-11-05T09:00:00.000Z",
    postProcessJob: {
      id: "post-1",
      status: "RUNNING",
      createdAt: "2026-11-05T09:00:00.000Z",
      updatedAt: "2026-11-05T09:00:00.000Z",
    },
    counts: {
      items: 73,
      createdActivities: 73,
      readyActivities: 50,
      processingActivities: 23,
      analysisFailedActivities: 0,
      eventLogs: 0,
    },
    ...overrides,
  };
}

function item(overrides: Partial<ImportBatchItem> = {}): ImportBatchItem {
  return {
    id: "item-1",
    position: 0,
    status: "DONE",
    sourceKind: "FILE",
    sourceUid: "file-1",
    attempts: 0,
    createdAt: "2026-11-05T09:00:00.000Z",
    updatedAt: "2026-11-05T09:00:00.000Z",
    ...overrides,
  };
}

describe("import batch progress model", () => {
  it("shows a safe failure message based on status, never worker diagnostic text", () => {
    expect(
      hasImportItemFailure(
        item({
          status: "DEAD",
          lastError: "Prisma at /Users/private/server.ts",
        }),
      ),
    ).toBe(true);
    expect(hasImportItemFailure(item({ status: "FAILED" }))).toBe(true);
    expect(
      hasImportItemFailure(
        item({ status: "SKIPPED", lastError: "Spawned child jobs" }),
      ),
    ).toBe(false);
  });
  it("does not treat file-level DONE as full pipeline completion", () => {
    const current = batch();

    expect(getImportBatchActivityProgress(current)).toMatchObject({
      ready: 50,
      processing: 23,
      settled: 50,
    });
    expect(isImportPipelineSettled(current)).toBe(false);
    expect(isImportPipelineSuccessful(current)).toBe(false);
  });

  it("settles only after every activity has finished analysis", () => {
    const current = batch({
      postProcessJob: {
        id: "post-1",
        status: "COMPLETED",
        createdAt: "2026-11-05T09:00:00.000Z",
        updatedAt: "2026-11-05T09:00:06.000Z",
      },
      counts: {
        items: 73,
        createdActivities: 73,
        readyActivities: 73,
        processingActivities: 0,
        analysisFailedActivities: 0,
        eventLogs: 0,
      },
    });

    expect(isImportPipelineSettled(current)).toBe(true);
    expect(isImportPipelineSuccessful(current)).toBe(true);
  });

  it("shows the activity analysis phase after the file item is done", () => {
    const current = item({
      activity: {
        id: 1,
        hashId: "activity-1",
        processingStatus: ActivityProcessingStatus.ANALYZING,
      },
    });

    expect(resolveImportItemDisplayStatus(current)).toEqual({
      kind: "activity",
      status: ActivityProcessingStatus.ANALYZING,
    });
  });

  it("uses READY when the activity has a ready timestamp", () => {
    const current = item({
      activity: {
        id: 1,
        hashId: "activity-1",
        processingStatus: ActivityProcessingStatus.ANALYZING,
        readyAt: "2026-11-05T09:00:06.000Z",
      },
    });

    expect(resolveImportItemDisplayStatus(current)).toEqual({
      kind: "activity",
      status: ActivityProcessingStatus.READY,
    });
  });

  it("treats ASSOCIATED_NO_REBUILD as successful completion without requiring createdActivities (IMP06)", () => {
    const associatedOnly = batch({
      status: "COMPLETED",
      totalCount: 1,
      successCount: 1,
      failedCount: 0,
      skippedCount: 0,
      counts: {
        items: 1,
        createdActivities: 0,
        readyActivities: 1,
        processingActivities: 0,
        analysisFailedActivities: 0,
        eventLogs: 0,
      },
      postProcessJob: {
        id: "post-ok",
        status: "COMPLETED",
        isTerminal: true,
        retrying: false,
        createdAt: "2026-11-05T09:00:00.000Z",
        updatedAt: "2026-11-05T09:00:02.000Z",
      },
    });

    expect(getImportBatchActivityProgress(associatedOnly)).toMatchObject({
      ready: 1,
      failed: 0,
      settled: 1,
      total: 1,
    });
    expect(isImportPipelineSettled(associatedOnly)).toBe(true);
    expect(isImportPipelineSuccessful(associatedOnly)).toBe(true);
  });

  it("keeps polling with backoff while postProcessJob is FAILED and stops on DEAD (IMP07)", () => {
    const retrying = batch({
      status: "COMPLETED",
      totalCount: 1,
      successCount: 1,
      failedCount: 0,
      skippedCount: 0,
      counts: {
        items: 1,
        createdActivities: 1,
        readyActivities: 1,
        processingActivities: 0,
        analysisFailedActivities: 0,
        eventLogs: 0,
      },
      postProcessJob: {
        id: "post-retry",
        status: "FAILED",
        isTerminal: false,
        retrying: true,
        attempts: 1,
        nextAttemptAt: new Date(Date.now() + 8_000).toISOString(),
        createdAt: "2026-11-05T09:00:00.000Z",
        updatedAt: "2026-11-05T09:00:01.000Z",
      },
    });

    expect(isImportPipelineSettled(retrying)).toBe(false);
    expect(isImportPipelineSuccessful(retrying)).toBe(false);
    const interval = getImportPipelinePollIntervalMs(retrying);
    expect(typeof interval).toBe("number");
    expect(interval as number).toBeGreaterThanOrEqual(3000);

    const dead = batch({
      ...retrying,
      postProcessJob: {
        ...retrying.postProcessJob!,
        status: "DEAD",
        isTerminal: true,
        retrying: false,
      },
    });
    expect(isImportPipelineSettled(dead)).toBe(true);
    expect(isImportPipelineSuccessful(dead)).toBe(false);
    expect(getImportPipelinePollIntervalMs(dead)).toBe(false);
  });
});
