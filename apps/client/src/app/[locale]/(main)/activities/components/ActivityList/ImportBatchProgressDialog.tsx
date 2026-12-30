"use client";

import { sectionHeaderInsetClassName } from "@/components/ui/section-header";


import React, { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircleIcon,
  CheckmarkCircle02Icon,
  Clock01Icon,
  Loading03Icon,
  Notification02Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  AdaptiveDialog,
  AdaptiveDialogContent,
  AdaptiveDialogDescription,
  AdaptiveDialogFooter,
  AdaptiveDialogHeader,
  AdaptiveDialogTitle,
  adaptiveDialogFooterActionButtonClassName,
  adaptiveDialogFooterActionsClassName,
} from "@/components/ui/adaptive-dialog";
import { cn } from "@/lib/utils";
import {
  ActivityProcessingStatus,
  fetchImportBatch,
  fetchImportBatchItems,
  type ImportBatchJobStatus,
  type ImportBatchSummary,
  type ImportItemJobStatus,
  type UserPostProcessJobStatus,
} from "@/api/activities";
import { queryKeys } from "@/lib/query-keys";
import { invalidateAfterActivityPipelineComplete } from "@/lib/query-invalidation";
import { trackCompletedImportBatch } from "@deployment/managed-ui";
import { getLocalizedActivityTitle } from "@/lib/activity-title";
import {
  getImportBatchActivityProgress,
  getImportPipelinePollIntervalMs,
  hasImportItemFailure,
  isImportPipelineSettled,
  isImportPipelineSuccessful,
  resolveImportItemDisplayStatus,
} from "./import-batch-progress-model";

export const RECENT_IMPORT_BATCH_STORAGE_KEY = "recent-import-batch-ids";
const RECENT_IMPORT_BATCHES_UPDATED_EVENT = "recent-import-batches-updated";
const MAX_RECENT_IMPORT_BATCHES = 5;

const BATCH_STATUS_LABEL_KEYS: Record<ImportBatchJobStatus, string> = {
  QUEUED: "importProgress.status.batchQueued",
  RUNNING: "importProgress.status.batchRunning",
  COMPLETED: "importProgress.status.batchCompleted",
  PARTIAL_FAILED: "importProgress.status.batchPartialFailed",
  FAILED: "importProgress.status.batchFailed",
  CANCELLED: "importProgress.status.batchCancelled",
};

const ITEM_STATUS_LABEL_KEYS: Record<ImportItemJobStatus, string> = {
  QUEUED: "importProgress.status.itemQueued",
  NORMALIZING: "importProgress.status.itemNormalizing",
  MATERIALIZING: "importProgress.status.itemMaterializing",
  PARQUET_BUILDING: "importProgress.status.itemParquetBuilding",
  DONE: "importProgress.status.itemDone",
  SKIPPED: "importProgress.status.itemSkipped",
  FAILED: "importProgress.status.itemFailed",
  DEAD: "importProgress.status.itemDead",
};

const POST_PROCESS_STATUS_LABEL_KEYS: Record<UserPostProcessJobStatus, string> =
  {
    PENDING: "importProgress.status.postPending",
    RUNNING: "importProgress.status.postRunning",
    COMPLETED: "importProgress.status.postCompleted",
    FAILED: "importProgress.status.postFailed",
    DEAD: "importProgress.status.postDead",
  };

const ACTIVITY_PROCESSING_STATUS_LABEL_KEYS: Record<
  ActivityProcessingStatus,
  string
> = {
  RECEIVED: "importProgress.activityProcessingStatus.received",
  NORMALIZED: "importProgress.activityProcessingStatus.normalized",
  DEDUPED: "importProgress.activityProcessingStatus.deduped",
  MATERIALIZED: "importProgress.activityProcessingStatus.materialized",
  PARQUET_READY: "importProgress.activityProcessingStatus.parquetReady",
  ANALYZING: "importProgress.activityProcessingStatus.analyzing",
  READY: "importProgress.activityProcessingStatus.ready",
  PARTIAL_FAILED: "importProgress.activityProcessingStatus.partialFailed",
  FAILED: "importProgress.activityProcessingStatus.failed",
};

function readRecentImportBatchIds(): string[] {
  // 仅保留最近几个批次 id，用于用户离开上传弹窗后仍能回到进度视图。
  if (typeof window === "undefined") return [];

  try {
    const raw = window.localStorage.getItem(RECENT_IMPORT_BATCH_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((value): value is string => typeof value === "string")
      : [];
  } catch {
    return [];
  }
}

function writeRecentImportBatchIds(batchIds: string[]) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(
    RECENT_IMPORT_BATCH_STORAGE_KEY,
    JSON.stringify(batchIds.slice(0, MAX_RECENT_IMPORT_BATCHES)),
  );
  window.dispatchEvent(new Event(RECENT_IMPORT_BATCHES_UPDATED_EVENT));
}

export function rememberRecentImportBatchId(batchId: string) {
  const current = readRecentImportBatchIds().filter(
    (value) => value !== batchId,
  );
  writeRecentImportBatchIds([batchId, ...current]);
}

export function getLatestRecentImportBatchId() {
  return readRecentImportBatchIds()[0] ?? null;
}

export function ImportBatchProgressDialog({
  open,
  onOpenChange,
  batchId,
  onOverallDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  batchId: string | null;
  onOverallDone?: (batchId: string) => void;
}) {
  const queryClient = useQueryClient();
  const t = useTranslations("activities");
  const tActivityTitle = useTranslations("ActivityTitle");
  const settledBatchIdRef = useRef<string | null>(null);
  const analyticsBatchIdRef = useRef<string | null>(null);
  const batchQuery = useQuery({
    queryKey: queryKeys.import.batch(batchId),
    queryFn: () => fetchImportBatch(batchId!),
    // 即使进度弹窗关闭，也要继续轮询到“批次 + 用户后处理”都结束，
    // 否则首页/PMC 等依赖数据不会在真正完成时刷新。
    enabled: !!batchId,
    refetchOnWindowFocus: false,
    refetchInterval: (query) => {
      // 批次完成后仍可能有用户级后处理（PMC/体能指标/通知），两段都结束才停止轮询。
      const batch = query.state.data as ImportBatchSummary | undefined;
      if (!batchId) return false;
      if (!batch) return 2000;

      return getImportPipelinePollIntervalMs(batch);
    },
  });

  const batch = batchQuery.data;
  const activityProgress = getImportBatchActivityProgress(batch);
  const completedCount = activityProgress.settled;
  const progressPercent = batch?.totalCount
    ? Math.min(100, Math.round((completedCount / batch.totalCount) * 100))
    : 0;
  const pipelineSettled = isImportPipelineSettled(batch);
  const pipelineSuccessful = isImportPipelineSuccessful(batch);
  const pipelineFailed = pipelineSettled && !pipelineSuccessful;

  const itemsQuery = useQuery({
    queryKey: queryKeys.import.batchItems(batchId),
    queryFn: () => fetchImportBatchItems(batchId!),
    enabled: !!batchId && open,
    refetchOnWindowFocus: false,
    refetchInterval: batchId && open && !pipelineSettled ? 3000 : false,
  });

  useEffect(() => {
    // 首次观察到整体完成时刷新依赖导入结果的页面数据，避免列表仍显示旧活动状态。
    if (!batchId || !pipelineSettled) return;
    if (settledBatchIdRef.current === batchId) return;

    settledBatchIdRef.current = batchId;

    const activityIds = itemsQuery.data?.items
      ?.map((item) => item.activity?.hashId)
      .filter((id): id is string => typeof id === "string" && id.length > 0);
    void invalidateAfterActivityPipelineComplete(queryClient, {
      batchId,
      activityIds: activityIds && activityIds.length > 0 ? activityIds : undefined,
    });
    onOverallDone?.(batchId);
  }, [batchId, itemsQuery.data?.items, onOverallDone, pipelineSettled, queryClient]);

  const visibleItems = useMemo(
    () => itemsQuery.data?.items ?? [],
    [itemsQuery.data?.items],
  );

  useEffect(() => {
    if (!batchId || !batch || !pipelineSuccessful || batch.successCount <= 0)
      return;
    if (open && itemsQuery.isLoading) return;
    if (analyticsBatchIdRef.current === batchId) return;

    analyticsBatchIdRef.current = batchId;
    trackCompletedImportBatch(batch, visibleItems);
  }, [
    batch,
    batchId,
    itemsQuery.isLoading,
    open,
    pipelineSuccessful,
    visibleItems,
  ]);

  const getBatchStatusLabel = (status?: ImportBatchSummary["status"]) => {
    if (!status) return "-";
    return t(
      BATCH_STATUS_LABEL_KEYS[status] ?? "importProgress.status.batchQueued",
    );
  };

  const getItemStatusLabel = (status?: ImportItemJobStatus) => {
    if (!status) return "-";
    return t(
      ITEM_STATUS_LABEL_KEYS[status] ?? "importProgress.status.itemQueued",
    );
  };

  const getPostProcessStatusLabel = (
    status?: NonNullable<ImportBatchSummary["postProcessJob"]>["status"],
  ) => {
    if (!status) return t("importProgress.status.postWaiting");
    return t(
      POST_PROCESS_STATUS_LABEL_KEYS[status] ??
        "importProgress.status.postWaiting",
    );
  };

  const getActivityProcessingStatusLabel = (status?: string) => {
    if (!status) return t("importProgress.activityProcessingStatus.unknown");
    const key =
      ACTIVITY_PROCESSING_STATUS_LABEL_KEYS[status as ActivityProcessingStatus];
    return key ? t(key) : t("importProgress.activityProcessingStatus.unknown");
  };

  const getStatusTone = (status?: string) => {
    if (!status) return "bg-muted text-muted-foreground";
    if (
      status === "FAILED" ||
      status === "DEAD" ||
      status === "PARTIAL_FAILED" ||
      status === "CANCELLED"
    ) {
      return "bg-destructive-soft text-destructive";
    }
    if (status === "DONE" || status === "COMPLETED" || status === "READY") {
      return "bg-success-soft text-success";
    }
    if (status === "SKIPPED") {
      return "bg-warning-soft text-warning";
    }
    return "bg-info-soft text-info";
  };

  return (
    <AdaptiveDialog open={open} onOpenChange={onOpenChange}>
      <AdaptiveDialogContent
        className="flex max-h-[96dvh] flex-col overflow-hidden"
        desktopClassName="sm:max-w-[640px]"
      >
        <AdaptiveDialogHeader className="shrink-0">
          <AdaptiveDialogTitle>
            {pipelineSuccessful
              ? t("importProgress.completedTitle")
              : pipelineFailed
                ? t("importProgress.failedTitle")
                : t("importProgress.title")}
          </AdaptiveDialogTitle>
          <AdaptiveDialogDescription>
            {pipelineSuccessful
              ? t("importProgress.completedDescription")
              : pipelineFailed
                ? t("importProgress.failedDescription")
                : t("importProgress.description")}
          </AdaptiveDialogDescription>
        </AdaptiveDialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-x-hidden overflow-y-auto overscroll-contain p-4">
          <div role="status" className="rounded-control bg-surface p-3">
            <div className="flex items-start gap-3">
              {pipelineSuccessful ? (
                <HugeIcon
                  icon={CheckmarkCircle02Icon}
                  aria-hidden="true"
                  className="mt-1 h-4 w-4 shrink-0 text-success"
                />
              ) : pipelineFailed ? (
                <HugeIcon
                  icon={AlertCircleIcon}
                  aria-hidden="true"
                  className="mt-1 h-4 w-4 shrink-0 text-destructive"
                />
              ) : (
                <HugeIcon
                  icon={Notification02Icon}
                  aria-hidden="true"
                  className="mt-1 h-4 w-4 shrink-0 text-muted-foreground"
                />
              )}
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-medium leading-5">
                  {pipelineSuccessful
                    ? t("importProgress.doneHint")
                    : pipelineFailed
                      ? t("importProgress.failedHint")
                      : t("importProgress.laterHint")}
                </p>
                <p className="text-mobile-caption pc:text-xs leading-5 text-muted-foreground">
                  {t("importProgress.notificationHint")}
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium">
                {t("importProgress.progressLabel")}
              </span>
              <span className="tabular-nums text-muted-foreground">
                {completedCount}/{batch?.totalCount ?? 0} ({progressPercent}%)
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-track">
              <div
                className="h-full rounded-full bg-success transition-[width]"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-control bg-surface p-3">
              <div className="text-mobile-caption pc:text-caption text-muted-foreground">
                {t("importProgress.total")}
              </div>
              <div className="mt-1 text-title font-semibold tabular-nums">
                {batch?.totalCount ?? 0}
              </div>
            </div>
            <div className="rounded-control bg-surface p-3">
              <div className="text-mobile-caption pc:text-caption text-muted-foreground">
                {t("importProgress.ready")}
              </div>
              <div className="mt-1 text-title font-semibold tabular-nums text-success">
                {activityProgress.ready}
              </div>
            </div>
            <div className="rounded-control bg-surface p-3">
              <div className="text-mobile-caption pc:text-caption text-muted-foreground">
                {t("importProgress.failed")}
              </div>
              <div className="mt-1 text-title font-semibold tabular-nums text-destructive">
                {activityProgress.failed}
              </div>
            </div>
            <div className="rounded-control bg-surface p-3">
              <div className="text-mobile-caption pc:text-caption text-muted-foreground">
                {t("importProgress.skipped")}
              </div>
              <div className="mt-1 text-title font-semibold tabular-nums text-warning">
                {batch?.skippedCount ?? 0}
              </div>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-control bg-surface p-3">
              <div className="text-mobile-caption pc:text-caption text-muted-foreground">
                {t("importProgress.batchStatus")}
              </div>
              <div className="mt-2">
                <span
                  className={cn(
                    "inline-flex rounded-badge px-2 py-1 text-mobile-caption pc:text-caption font-medium",
                    getStatusTone(batch?.status),
                  )}
                >
                  {getBatchStatusLabel(batch?.status)}
                </span>
              </div>
            </div>
            <div className="rounded-control bg-surface p-3">
              <div className="text-mobile-caption pc:text-caption text-muted-foreground">
                {t("importProgress.postProcessStatus")}
              </div>
              <div className="mt-2">
                <span
                  className={cn(
                    "inline-flex rounded-badge px-2 py-1 text-mobile-caption pc:text-caption font-medium",
                    getStatusTone(batch?.postProcessJob?.status),
                  )}
                >
                  {getPostProcessStatusLabel(batch?.postProcessJob?.status)}
                </span>
              </div>
            </div>
          </div>

          <div>
            <div className={`${sectionHeaderInsetClassName}`}>
              <h4 className="text-sm font-medium">
                {t("importProgress.itemListTitle")}
              </h4>
              {(batchQuery.isFetching || itemsQuery.isFetching) && (
                <HugeIcon icon={Loading03Icon} className="h-4 w-4 animate-spin text-muted-foreground" />
              )}
            </div>

            <div className="flex flex-col space-y-2">
              {itemsQuery.isError ? (
                <div className="rounded-control bg-destructive-soft p-3 text-body text-destructive">
                  {t("importProgress.itemsLoadFailed")}
                </div>
              ) : visibleItems.length > 0 ? (
                <div className="space-y-2">
                  {visibleItems.map((item) => (
                    <div key={item.id} className="rounded-control bg-surface px-4 py-3 text-body">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div
                            className="max-w-full truncate font-medium"
                            title={
                              item.sourceObject?.fileName ??
                              (item.activity
                                ? getLocalizedActivityTitle(
                                    item.activity,
                                    tActivityTitle,
                                  )
                                : null) ??
                              `${t("importProgress.item")} ${item.position + 1}`
                            }
                          >
                            {item.sourceObject?.fileName ??
                              (item.activity
                                ? getLocalizedActivityTitle(
                                    item.activity,
                                    tActivityTitle,
                                  )
                                : null) ??
                              `${t("importProgress.item")} ${item.position + 1}`}
                          </div>
                          {!hasImportItemFailure(item) && (
                            <div className="mt-1 text-mobile-caption pc:text-xs text-muted-foreground">
                              {item.activity?.processingStatus
                                ? t("importProgress.activityStatus", {
                                    status: getActivityProcessingStatusLabel(
                                      item.activity.processingStatus,
                                    ),
                                  })
                                : item.activity?.readyAt
                                  ? t("importProgress.ready")
                                  : t("importProgress.waiting")}
                            </div>
                          )}
                        </div>
                        {(() => {
                          const displayStatus =
                            resolveImportItemDisplayStatus(item);
                          return (
                            <span
                              className={cn(
                                "shrink-0 rounded-full px-2 py-1 text-mobile-caption pc:text-xs font-medium",
                                getStatusTone(displayStatus.status),
                              )}
                            >
                              {displayStatus.kind === "activity"
                                ? getActivityProcessingStatusLabel(
                                    displayStatus.status,
                                  )
                                : getItemStatusLabel(displayStatus.status)}
                            </span>
                          );
                        })()}
                      </div>
                      {hasImportItemFailure(item) && (
                        <div className="mt-2 flex items-start gap-2 text-mobile-caption pc:text-caption text-destructive">
                          <HugeIcon icon={AlertCircleIcon} className="mt-1 h-3.5 w-3.5 shrink-0" />
                          <span className="break-words">
                            {t(
                              item.lastErrorCode ===
                                "IMPORT_ACTIVITY_START_IN_FUTURE"
                                ? "importProgress.activityStartInFuture"
                                : "importProgress.processingFailed",
                            )}
                          </span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-control bg-surface p-3 text-body text-muted-foreground">
                  {t("importProgress.waitingForItems")}
                </div>
              )}
            </div>
          </div>
        </div>

        <AdaptiveDialogFooter
          className={cn(adaptiveDialogFooterActionsClassName, "shrink-0")}
        >
          <Button
            type="button"
            variant="outline"
            size="dialog-action"
            className={cn(
              adaptiveDialogFooterActionButtonClassName,
              "w-full flex-none pc:w-auto",
            )}
            onClick={() => onOpenChange(false)}
          >
            {pipelineSettled
              ? t("importProgress.close")
              : t("importProgress.continueLater")}
          </Button>
        </AdaptiveDialogFooter>
      </AdaptiveDialogContent>
    </AdaptiveDialog>
  );
}

export function RecentImportBatchButton() {
  const t = useTranslations("activities");
  const [latestBatchId, setLatestBatchId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const update = () => setLatestBatchId(getLatestRecentImportBatchId());
    update();
    window.addEventListener(RECENT_IMPORT_BATCHES_UPDATED_EVENT, update);
    return () =>
      window.removeEventListener(RECENT_IMPORT_BATCHES_UPDATED_EVENT, update);
  }, []);

  if (!latestBatchId) return null;

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <HugeIcon icon={Clock01Icon} className="h-4 w-4 lg:mr-2" />
        <span className="hidden lg:block">{t("importProgress.openEntry")}</span>
      </Button>
      <ImportBatchProgressDialog
        open={open}
        onOpenChange={setOpen}
        batchId={latestBatchId}
      />
    </>
  );
}
