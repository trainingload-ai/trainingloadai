"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  Download,
  GripVertical,
  Loader2,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { ToolActionButton } from "@/components/ToolActionButton";
import { trackToolEvent } from "@/lib/tool-analytics";
import type {
  CombineFitOptions,
  CombinedFitResult,
  LapMergeMode,
  OverlapHandling,
  ParsedFitSegment,
  SegmentGapAnalysis,
} from "@/lib/fit-combiner";
import styles from "./combine-fit-files.module.css";

type FitCombinerModule = typeof import("@/lib/fit-combiner");

const DEFAULT_OPTIONS: CombineFitOptions = {
  keepOriginalTimestamps: true,
  overlapHandling: "trim",
  recalculateTotals: true,
  lapMode: "preserve",
  includeEvents: true,
};

function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, "0")}m ${String(secs).padStart(2, "0")}s`;
  }
  return `${mins}m ${String(secs).padStart(2, "0")}s`;
}

function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters <= 0) return "0.00 km";
  const km = meters / 1000;
  const mi = meters / 1609.344;
  return `${km.toFixed(2)} km (${mi.toFixed(2)} mi)`;
}

function formatShortDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters <= 0) return "0.00 km";
  return `${(meters / 1000).toFixed(2)} km`;
}

function formatSpeed(mps: number | null): string {
  if (mps == null || !Number.isFinite(mps) || mps <= 0) return "—";
  const kph = mps * 3.6;
  const mph = mps * 2.236936;
  return `${kph.toFixed(1)} km/h (${mph.toFixed(1)} mph)`;
}

function formatTimestampRange(startMs: number, endMs: number): string {
  const start = new Date(startMs);
  const end = new Date(endMs);
  const datePart = start.toISOString().slice(0, 10);
  const startClock = start.toISOString().slice(11, 19);
  const endClock = end.toISOString().slice(11, 19);
  const sameDay =
    start.toISOString().slice(0, 10) === end.toISOString().slice(0, 10);
  return sameDay
    ? `${datePart} ${startClock}–${endClock} UTC`
    : `${datePart} ${startClock} → ${end.toISOString().slice(0, 10)} ${endClock} UTC`;
}

function formatGapMs(ms: number): string {
  return formatDuration(Math.abs(ms) / 1000);
}

const BLOB_URL_REVOKE_DELAY_MS = 1000;

export function downloadBinaryFit(bytes: Uint8Array, fileName: string) {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: "application/vnd.ant.fit" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Delay revocation so iOS Safari finishes initiating the blob download.
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, BLOB_URL_REVOKE_DELAY_MS);
}

export function CombineFitFilesClient() {
  const t = useTranslations("combineFitFiles.client");
  const [combinerMod, setCombinerMod] = useState<FitCombinerModule | null>(null);
  const [segments, setSegments] = useState<ParsedFitSegment[]>([]);
  const [options, setOptions] = useState<CombineFitOptions>(DEFAULT_OPTIONS);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [isDropActive, setIsDropActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [liveStatus, setLiveStatus] = useState("");
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [inputOrigin, setInputOrigin] = useState<"example" | "user">("user");

  const fileInputRef = useRef<HTMLInputElement>(null);
  const liveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const buttonRefs = useRef<Map<string, HTMLButtonElement | null>>(new Map());

  const announce = useCallback((message: string, delayMs = 0) => {
    if (liveTimerRef.current) {
      clearTimeout(liveTimerRef.current);
      liveTimerRef.current = null;
    }
    if (delayMs > 0) {
      setLiveStatus("");
      liveTimerRef.current = setTimeout(() => {
        setLiveStatus(message);
      }, delayMs);
    } else {
      setLiveStatus(message);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (liveTimerRef.current) clearTimeout(liveTimerRef.current);
    };
  }, []);

  const ensureCombiner = useCallback(async (): Promise<FitCombinerModule> => {
    if (combinerMod) return combinerMod;
    const loaded = await import("@/lib/fit-combiner");
    setCombinerMod(loaded);
    return loaded;
  }, [combinerMod]);

  const handleFiles = useCallback(
    async (fileList: FileList | File[], method: "drop" | "picker") => {
      const files = Array.from(fileList);
      if (files.length === 0) return;

      setIsLoadingFiles(true);
      setError(null);
      try {
        const mod = await ensureCombiner();
        const isReplacingSample = inputOrigin === "example";
        const currentUserCount = isReplacingSample ? 0 : segments.length;
        const remainingSlots = mod.MAX_FIT_COMBINE_FILES - currentUserCount;
        if (remainingSlots <= 0) {
          setError(t("errors.maxFiles", { max: mod.MAX_FIT_COMBINE_FILES }));
          return;
        }

        const slice = files.slice(0, remainingSlots);
        const parsedBatch: ParsedFitSegment[] = [];
        const errors: string[] = [];

        for (const file of slice) {
          try {
            const buffer = await file.arrayBuffer();
            const parsed = mod.parseFitActivityFile(file.name, buffer);
            parsedBatch.push(parsed);
          } catch (err) {
            errors.push(
              err instanceof Error
                ? err.message
                : t("errors.parseFallback", { fileName: file.name }),
            );
          }
        }

        if (parsedBatch.length > 0) {
          setInputOrigin("user");
          setSegments((prev) =>
            mod.sortSegmentsChronologically(
              isReplacingSample ? parsedBatch : [...prev, ...parsedBatch],
            ),
          );
          trackToolEvent("tool_file_selected", "activity_file_converter", {
            action: "combine_fit_files",
            input_method: method,
            source_format: "fit",
            status: "parsed",
          });
          announce(
            isReplacingSample
              ? t("announcements.replacedFiles", { count: parsedBatch.length })
              : t("announcements.addedFiles", { count: parsedBatch.length }),
          );
        }

        if (errors.length > 0) {
          setError(errors.join(" "));
          trackToolEvent("tool_failed", "activity_file_converter", {
            action: "combine_fit_files",
            error_code: "parse_failed",
          });
        }
      } catch (err) {
        setError(
          err instanceof Error ? err.message : t("errors.loadParserFallback"),
        );
      } finally {
        setIsLoadingFiles(false);
      }
    },
    [announce, ensureCombiner, inputOrigin, segments.length, t],
  );

  const handleLoadSample = useCallback(async () => {
    setIsLoadingFiles(true);
    setError(null);
    try {
      const mod = await ensureCombiner();
      const samples = mod.createSampleSplitFitFiles();
      const parsed = samples.map((sample, index) =>
        mod.parseFitActivityFile(
          sample.fileName,
          sample.buffer,
          `sample-split-${index}`,
        ),
      );
      setInputOrigin("example");
      setSegments(mod.sortSegmentsChronologically(parsed));
      setOptions(DEFAULT_OPTIONS);
      trackToolEvent("tool_started", "activity_file_converter", {
        action: "combine_fit_files_sample",
        input_origin: "example",
      });
      announce(t("announcements.loadedSample"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("errors.sampleFallback"));
    } finally {
      setIsLoadingFiles(false);
    }
  }, [announce, ensureCombiner, t]);

  const moveSegment = useCallback(
    (index: number, direction: -1 | 1) => {
      const nextIndex = index + direction;
      if (nextIndex < 0 || nextIndex >= segments.length) return;
      const moved = segments[index];
      const updated = [...segments];
      updated.splice(index, 1);
      updated.splice(nextIndex, 0, moved);
      setSegments(updated);

      // Keep focus on the activated button, or shift to the alternate button if boundary-disabled
      const willDisable =
        direction === -1 ? nextIndex === 0 : nextIndex === updated.length - 1;
      const focusKey = willDisable
        ? `${moved.id}-${direction === -1 ? "down" : "up"}`
        : `${moved.id}-${direction === -1 ? "up" : "down"}`;
      requestAnimationFrame(() => {
        buttonRefs.current.get(focusKey)?.focus();
      });

      announce(
        t("announcements.movedSegment", {
          fileName: moved.fileName,
          position: nextIndex + 1,
          total: updated.length,
        }),
        150,
      );
    },
    [announce, segments, t],
  );

  const handleSortChronologically = useCallback(() => {
    if (!combinerMod || segments.length < 2) return;
    setSegments((prev) => combinerMod.sortSegmentsChronologically(prev));
    announce(t("announcements.sortedChronologically"));
  }, [announce, combinerMod, segments.length, t]);

  const handleRemoveSegment = useCallback(
    (id: string) => {
      const target = segments.find((s) => s.id === id);
      setSegments((prev) => prev.filter((s) => s.id !== id));
      setError(null);
      if (target) {
        announce(t("announcements.removedFile", { fileName: target.fileName }));
      }
    },
    [announce, segments, t],
  );

  const handleClearAll = useCallback(() => {
    setSegments([]);
    setInputOrigin("user");
    setError(null);
    announce(t("announcements.clearedAll"));
  }, [announce, t]);

  const handleItemDragStart = (index: number) => {
    setDragIndex(index);
  };

  const handleItemDragOver = (
    event: DragEvent<HTMLLIElement>,
    index: number,
  ) => {
    event.preventDefault();
    if (dragIndex != null && dragIndex !== index) {
      setDragOverIndex(index);
    }
  };

  const handleItemDrop = (
    event: DragEvent<HTMLLIElement>,
    targetIndex: number,
  ) => {
    event.preventDefault();
    if (dragIndex == null || dragIndex === targetIndex) {
      setDragIndex(null);
      setDragOverIndex(null);
      return;
    }
    const moved = segments[dragIndex];
    const updated = [...segments];
    updated.splice(dragIndex, 1);
    updated.splice(targetIndex, 0, moved);
    setSegments(updated);
    setDragIndex(null);
    setDragOverIndex(null);
    announce(
      t("announcements.movedSegment", {
        fileName: moved.fileName,
        position: targetIndex + 1,
        total: updated.length,
      }),
    );
  };

  const handleItemDragEnd = () => {
    setDragIndex(null);
    setDragOverIndex(null);
  };

  const gapAnalyses: SegmentGapAnalysis[] = useMemo(() => {
    if (!combinerMod || segments.length < 2) return [];
    return combinerMod.analyzeSegmentGaps(segments);
  }, [combinerMod, segments]);

  const hasOverlap = useMemo(
    () => gapAnalyses.some((gap) => gap.status === "overlap"),
    [gapAnalyses],
  );

  const mergeOutcome = useMemo<{
    result: CombinedFitResult | null;
    error: string | null;
  }>(() => {
    if (!combinerMod || segments.length < 2) {
      return { result: null, error: null };
    }
    try {
      return {
        result: combinerMod.combineFitSegments(segments, options),
        error: null,
      };
    } catch (err) {
      return {
        result: null,
        error: err instanceof Error ? err.message : t("errors.combineFallback"),
      };
    }
  }, [combinerMod, options, segments, t]);

  const handleDownload = useCallback(() => {
    if (!mergeOutcome.result) return;
    downloadBinaryFit(
      mergeOutcome.result.bytes,
      mergeOutcome.result.summary.fileName,
    );
    trackToolEvent("tool_exported", "activity_file_converter", {
      action: "combine_fit_files",
      input_origin: inputOrigin,
      source_format: "fit",
      output_format: "fit",
      export_format: "fit",
      sport: mergeOutcome.result.summary.sport,
    });
    announce(
      t("announcements.downloadedFile", {
        fileName: mergeOutcome.result.summary.fileName,
        records: mergeOutcome.result.summary.recordCount,
      }),
    );
  }, [announce, inputOrigin, mergeOutcome.result, t]);

  const activeError = error ?? mergeOutcome.error;

  return (
    <div className={styles.workbench}>
      <section className={styles.panel}>
        <div className={styles.panelHead}>
          <div>
            <h2 className={styles.panelTitle}>{t("filesSectionTitle")}</h2>
            <p className={styles.panelMeta}>{t("filesSectionMeta")}</p>
          </div>
          <ToolActionButton
            intent="secondary"
            type="button"
            disabled={isLoadingFiles}
            onClick={handleLoadSample}
          >
            {isLoadingFiles ? (
              <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
            ) : (
              <Sparkles aria-hidden="true" className="size-3.5" />
            )}
            <span>{t("trySample")}</span>
          </ToolActionButton>
        </div>

        <input
          ref={fileInputRef}
          id="combine-fit-file-input"
          type="file"
          accept=".fit,application/octet-stream"
          multiple
          className={styles.srOnly}
          onChange={(event) => {
            if (event.target.files) {
              void handleFiles(event.target.files, "picker");
            }
            event.target.value = "";
          }}
        />

        <button
          type="button"
          className={styles.dropzone}
          data-dragging={isDropActive}
          aria-label={t("dropzoneAria")}
          aria-describedby="combine-fit-drop-hint"
          onClick={() => {
            trackToolEvent("tool_file_picker_opened", "activity_file_converter", {
              action: "combine_fit_files",
            });
            fileInputRef.current?.click();
          }}
          onDragEnter={(event) => {
            event.preventDefault();
            setIsDropActive(true);
          }}
          onDragOver={(event) => {
            event.preventDefault();
            setIsDropActive(true);
          }}
          onDragLeave={() => setIsDropActive(false)}
          onDrop={(event) => {
            event.preventDefault();
            setIsDropActive(false);
            if (event.dataTransfer.files?.length) {
              void handleFiles(event.dataTransfer.files, "drop");
            }
          }}
        >
          <span className={styles.dropzoneIcon} aria-hidden="true">
            <Upload className="size-5" />
          </span>
          <span className={styles.dropzoneLead}>
            <span className={styles.dropzoneAction}>{t("chooseFiles")}</span>
            <span>{t("dropRest")}</span>
          </span>
          <span id="combine-fit-drop-hint" className={styles.dropzoneHint}>
            {t("dropHint")}
          </span>
        </button>

        {activeError ? (
          <div role="alert" aria-live="assertive" className={styles.alertBox}>
            <AlertTriangle
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-destructive"
            />
            <span>{activeError}</span>
          </div>
        ) : null}

        {segments.length > 0 ? (
          <>
            <div className={styles.toolbarRow}>
              <span className={styles.panelMeta}>
                <span>{t("queuedCount", { count: segments.length })}</span>
                {segments.length < 2 ? <span>{t("addMoreHint")}</span> : null}
              </span>
              <div className={styles.toolbarGroup}>
                {segments.length >= 2 ? (
                  <ToolActionButton
                    intent="quiet"
                    type="button"
                    onClick={handleSortChronologically}
                  >
                    <ArrowUpDown aria-hidden="true" className="size-3.5" />
                    <span>{t("sortChronologically")}</span>
                  </ToolActionButton>
                ) : null}
                <ToolActionButton
                  intent="quiet"
                  type="button"
                  onClick={handleClearAll}
                >
                  <RotateCcw aria-hidden="true" className="size-3.5" />
                  <span>{t("clearAll")}</span>
                </ToolActionButton>
              </div>
            </div>

            <ol
              role="list"
              className={styles.segmentList}
              aria-label={t("segmentListAria")}
            >
              {segments.map((segment, index) => {
                const gapAfter = gapAnalyses[index];
                return (
                  <li
                    key={segment.id}
                    className={styles.segmentWrapper}
                    draggable
                    onDragStart={() => handleItemDragStart(index)}
                    onDragOver={(event) => handleItemDragOver(event, index)}
                    onDrop={(event) => handleItemDrop(event, index)}
                    onDragEnd={handleItemDragEnd}
                  >
                    <div
                      className={styles.segmentItem}
                      data-dragging={dragIndex === index}
                      data-drag-over={dragOverIndex === index}
                    >
                      <span
                        className={styles.dragHandle}
                        aria-hidden="true"
                        title={t("dragHandleTitle")}
                      >
                        <GripVertical className="size-4" />
                      </span>

                      <div className={styles.segmentMain}>
                        <div className={styles.segmentHeader}>
                          <span className={styles.orderBadge}>
                            {`#${index + 1}`}
                          </span>
                          <span className={styles.fileName}>
                            {segment.fileName}
                          </span>
                          <span className={styles.sportBadge}>
                            {segment.sport.replace(/_/g, " ")}
                          </span>
                          {!segment.integrityPassed ? (
                            <span className={styles.sportBadge}>
                              {t("inputCrcWarning")}
                            </span>
                          ) : null}
                        </div>
                        <div className={styles.segmentStats}>
                          <span>
                            {formatTimestampRange(
                              segment.startTimeMs,
                              segment.endTimeMs,
                            )}
                          </span>
                          <span>{formatDuration(segment.timerSeconds)}</span>
                          <span>
                            {formatShortDistance(segment.distanceMeters)}
                          </span>
                          <span>
                            {t("recordsCount", {
                              count: segment.recordCount.toLocaleString("en-US"),
                            })}
                          </span>
                          <span>{t("lapsCount", { count: segment.lapCount })}</span>
                        </div>
                      </div>

                      <div className={styles.segmentControls}>
                        <button
                          ref={(node) => {
                            buttonRefs.current.set(`${segment.id}-up`, node);
                          }}
                          type="button"
                          className={styles.iconButton}
                          disabled={index === 0}
                          aria-label={t("moveUpAria", {
                            fileName: segment.fileName,
                          })}
                          onClick={() => moveSegment(index, -1)}
                        >
                          <ArrowUp aria-hidden="true" className="size-3.5" />
                        </button>
                        <button
                          ref={(node) => {
                            buttonRefs.current.set(`${segment.id}-down`, node);
                          }}
                          type="button"
                          className={styles.iconButton}
                          disabled={index === segments.length - 1}
                          aria-label={t("moveDownAria", {
                            fileName: segment.fileName,
                          })}
                          onClick={() => moveSegment(index, 1)}
                        >
                          <ArrowDown aria-hidden="true" className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          className={`${styles.iconButton} ${styles.removeButton}`}
                          aria-label={t("removeAria", {
                            fileName: segment.fileName,
                          })}
                          onClick={() => handleRemoveSegment(segment.id)}
                        >
                          <Trash2 aria-hidden="true" className="size-3.5" />
                        </button>
                      </div>
                    </div>

                    {gapAfter ? (
                      <div
                        className={styles.gapIndicator}
                        data-status={gapAfter.status}
                      >
                        {gapAfter.status === "overlap" ? (
                          <>
                            <AlertTriangle
                              aria-hidden="true"
                              className="size-3.5 shrink-0 text-destructive"
                            />
                            <span>
                              <span>{t("overlapPrefix")}</span>
                              <strong>{formatGapMs(gapAfter.overlapMs)}</strong>
                              <span>
                                {options.keepOriginalTimestamps
                                  ? options.overlapHandling === "trim"
                                    ? t("overlapWillTrim")
                                    : t("overlapWillShift")
                                  : t("overlapSequentialShift")}
                              </span>
                            </span>
                          </>
                        ) : gapAfter.status === "contiguous" ? (
                          <span>
                            {t("contiguousTransition", {
                              duration: formatGapMs(gapAfter.gapMs),
                            })}
                          </span>
                        ) : (
                          <span>
                            <span>{t("gapPrefix")}</span>
                            <strong>{`+${formatGapMs(gapAfter.gapMs)}`}</strong>
                          </span>
                        )}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ol>
          </>
        ) : (
          <div className={styles.emptyState}>
            <span>{t("emptyStateBefore")}</span>
            <code>{t("emptyStateCode")}</code>
            <span>{t("emptyStateMiddle")}</span>
            <strong>{t("emptyStateStrong")}</strong>
            <span>{t("emptyStateAfter")}</span>
          </div>
        )}

        <div aria-live="polite" aria-atomic="true" className={styles.srOnly}>
          <span>{liveStatus}</span>
        </div>
      </section>

      <aside className={styles.panel} aria-labelledby="fit-combiner-options-title">
        <div>
          <h2 id="fit-combiner-options-title" className={styles.panelTitle}>
            {t("optionsSectionTitle")}
          </h2>
          <p className={styles.panelMeta}>{t("optionsSectionMeta")}</p>
        </div>

        <form
          className={styles.optionsForm}
          onSubmit={(event) => {
            event.preventDefault();
            handleDownload();
          }}
        >
          <fieldset className={styles.optionGroup}>
            <legend className={styles.optionLegend}>
              {t("timestampsLegend")}
            </legend>
            <label htmlFor="opt-keep-timestamps" className={styles.choiceCard}>
              <input
                id="opt-keep-timestamps"
                type="checkbox"
                className={styles.choiceInput}
                checked={options.keepOriginalTimestamps}
                aria-describedby="opt-keep-timestamps-desc"
                onChange={(event) =>
                  setOptions((prev) => ({
                    ...prev,
                    keepOriginalTimestamps: event.target.checked,
                  }))
                }
              />
              <span className={styles.choiceText}>
                <span className={styles.choiceTitle}>
                  {t("keepTimestampsTitle")}
                </span>
                <span
                  id="opt-keep-timestamps-desc"
                  className={styles.choiceDesc}
                >
                  {t("keepTimestampsDesc")}
                </span>
              </span>
            </label>

            {options.keepOriginalTimestamps &&
            (hasOverlap || segments.length >= 2) ? (
              <div className={styles.optionGroup}>
                <label htmlFor="opt-overlap-trim" className={styles.choiceCard}>
                  <input
                    id="opt-overlap-trim"
                    type="radio"
                    name="overlapHandling"
                    value="trim"
                    className={styles.choiceInput}
                    checked={options.overlapHandling === "trim"}
                    onChange={() =>
                      setOptions((prev) => ({
                        ...prev,
                        overlapHandling: "trim" satisfies OverlapHandling,
                      }))
                    }
                  />
                  <span className={styles.choiceText}>
                    <span className={styles.choiceTitle}>
                      {t("trimOverlapTitle")}
                    </span>
                    <span className={styles.choiceDesc}>
                      {t("trimOverlapDesc")}
                    </span>
                  </span>
                </label>
                <label
                  htmlFor="opt-overlap-shift"
                  className={styles.choiceCard}
                >
                  <input
                    id="opt-overlap-shift"
                    type="radio"
                    name="overlapHandling"
                    value="shift"
                    className={styles.choiceInput}
                    checked={options.overlapHandling === "shift"}
                    onChange={() =>
                      setOptions((prev) => ({
                        ...prev,
                        overlapHandling: "shift" satisfies OverlapHandling,
                      }))
                    }
                  />
                  <span className={styles.choiceText}>
                    <span className={styles.choiceTitle}>
                      {t("shiftOverlapTitle")}
                    </span>
                    <span className={styles.choiceDesc}>
                      {t("shiftOverlapDesc")}
                    </span>
                  </span>
                </label>
              </div>
            ) : null}
          </fieldset>

          <fieldset className={styles.optionGroup}>
            <legend className={styles.optionLegend}>
              {t("distanceLegend")}
            </legend>
            <label htmlFor="opt-recalc-totals" className={styles.choiceCard}>
              <input
                id="opt-recalc-totals"
                type="checkbox"
                className={styles.choiceInput}
                checked={options.recalculateTotals}
                aria-describedby="opt-recalc-totals-desc"
                onChange={(event) =>
                  setOptions((prev) => ({
                    ...prev,
                    recalculateTotals: event.target.checked,
                  }))
                }
              />
              <span className={styles.choiceText}>
                <span className={styles.choiceTitle}>
                  {t("recalcTotalsTitle")}
                </span>
                <span id="opt-recalc-totals-desc" className={styles.choiceDesc}>
                  {t("recalcTotalsDesc")}
                </span>
              </span>
            </label>
          </fieldset>

          <fieldset className={styles.optionGroup}>
            <legend className={styles.optionLegend}>{t("lapsLegend")}</legend>
            <label htmlFor="opt-laps-preserve" className={styles.choiceCard}>
              <input
                id="opt-laps-preserve"
                type="radio"
                name="lapMode"
                value="preserve"
                className={styles.choiceInput}
                checked={options.lapMode === "preserve"}
                onChange={() =>
                  setOptions((prev) => ({
                    ...prev,
                    lapMode: "preserve" satisfies LapMergeMode,
                  }))
                }
              />
              <span className={styles.choiceText}>
                <span className={styles.choiceTitle}>
                  {t("preserveLapsTitle")}
                </span>
                <span className={styles.choiceDesc}>
                  {t("preserveLapsDesc")}
                </span>
              </span>
            </label>
            <label htmlFor="opt-laps-boundaries" className={styles.choiceCard}>
              <input
                id="opt-laps-boundaries"
                type="radio"
                name="lapMode"
                value="file_boundaries"
                className={styles.choiceInput}
                checked={options.lapMode === "file_boundaries"}
                onChange={() =>
                  setOptions((prev) => ({
                    ...prev,
                    lapMode: "file_boundaries" satisfies LapMergeMode,
                  }))
                }
              />
              <span className={styles.choiceText}>
                <span className={styles.choiceTitle}>
                  {t("boundaryLapsTitle")}
                </span>
                <span className={styles.choiceDesc}>
                  {t("boundaryLapsDesc")}
                </span>
              </span>
            </label>
            <label htmlFor="opt-include-events" className={styles.choiceCard}>
              <input
                id="opt-include-events"
                type="checkbox"
                className={styles.choiceInput}
                checked={options.includeEvents}
                onChange={(event) =>
                  setOptions((prev) => ({
                    ...prev,
                    includeEvents: event.target.checked,
                  }))
                }
              />
              <span className={styles.choiceText}>
                <span className={styles.choiceTitle}>
                  {t("includeEventsTitle")}
                </span>
                <span className={styles.choiceDesc}>
                  {t("includeEventsDesc")}
                </span>
              </span>
            </label>
          </fieldset>

          {mergeOutcome.result ? (
            <div className={styles.summaryCard} aria-live="polite">
              <div className={styles.summaryHead}>
                <span className={styles.panelTitle}>{t("previewTitle")}</span>
                <span className={styles.crcBadge}>
                  <CheckCircle2 aria-hidden="true" className="size-3.5" />
                  <span>
                    {mergeOutcome.result.summary.headerCrcValid &&
                    mergeOutcome.result.summary.fileCrcValid
                      ? t("crcOk")
                      : t("crcPending")}
                  </span>
                </span>
              </div>

              <div className={styles.metricGrid}>
                <div className={styles.metricCell}>
                  <span className={styles.metricLabel}>
                    {t("metricDistance")}
                  </span>
                  <span className={styles.metricValue}>
                    {formatDistance(
                      mergeOutcome.result.summary.totalDistanceMeters,
                    )}
                  </span>
                </div>
                <div className={styles.metricCell}>
                  <span className={styles.metricLabel}>{t("metricTime")}</span>
                  <span className={styles.metricValue}>
                    {`${formatDuration(
                      mergeOutcome.result.summary.totalTimerSeconds,
                    )} / ${formatDuration(
                      mergeOutcome.result.summary.totalElapsedSeconds,
                    )}`}
                  </span>
                </div>
                <div className={styles.metricCell}>
                  <span className={styles.metricLabel}>{t("metricHr")}</span>
                  <span className={styles.metricValue}>
                    {mergeOutcome.result.summary.avgHeartRate != null
                      ? `${mergeOutcome.result.summary.avgHeartRate} / ${mergeOutcome.result.summary.maxHeartRate ?? "—"} bpm`
                      : "—"}
                  </span>
                </div>
                <div className={styles.metricCell}>
                  <span className={styles.metricLabel}>{t("metricPower")}</span>
                  <span className={styles.metricValue}>
                    {mergeOutcome.result.summary.avgPower != null
                      ? `${mergeOutcome.result.summary.avgPower} / ${mergeOutcome.result.summary.maxPower ?? "—"} W`
                      : "—"}
                  </span>
                </div>
                <div className={styles.metricCell}>
                  <span className={styles.metricLabel}>{t("metricSpeed")}</span>
                  <span className={styles.metricValue}>
                    {formatSpeed(mergeOutcome.result.summary.avgSpeedMps)}
                  </span>
                </div>
                <div className={styles.metricCell}>
                  <span className={styles.metricLabel}>
                    {t("metricElevation")}
                  </span>
                  <span className={styles.metricValue}>
                    {mergeOutcome.result.summary.totalAscentMeters != null
                      ? `+${mergeOutcome.result.summary.totalAscentMeters} m / -${mergeOutcome.result.summary.totalDescentMeters ?? 0} m`
                      : "—"}
                  </span>
                </div>
              </div>

              <div className={styles.noticeStrip}>
                <strong>{mergeOutcome.result.summary.fileName}</strong>
                <span>
                  {` · ${(mergeOutcome.result.summary.byteLength / 1024).toFixed(1)} KB · `}
                </span>
                <span>
                  {t("recordsCount", {
                    count:
                      mergeOutcome.result.summary.recordCount.toLocaleString(
                        "en-US",
                      ),
                  })}
                </span>
                <span>{" · "}</span>
                <span>
                  {t("lapsCount", {
                    count: mergeOutcome.result.summary.lapCount,
                  })}
                </span>
                {mergeOutcome.result.summary.trimmedOverlapRecords > 0 ? (
                  <span>
                    {t("trimmedSummary", {
                      count: mergeOutcome.result.summary.trimmedOverlapRecords,
                    })}
                  </span>
                ) : null}
                {mergeOutcome.result.summary.shiftedSegments > 0 ? (
                  <span>
                    {t("shiftedSummary", {
                      count: mergeOutcome.result.summary.shiftedSegments,
                    })}
                  </span>
                ) : null}
              </div>

              <ToolActionButton intent="primary" type="submit" fullWidth>
                <Download aria-hidden="true" className="size-4" />
                <span>{t("downloadButton")}</span>
              </ToolActionButton>
            </div>
          ) : (
            <ToolActionButton
              intent="primary"
              type="submit"
              fullWidth
              disabled
            >
              <Download aria-hidden="true" className="size-4" />
              <span>{t("addMoreButton")}</span>
            </ToolActionButton>
          )}
        </form>
      </aside>
    </div>
  );
}
