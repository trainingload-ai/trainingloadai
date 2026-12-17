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
  ArrowRight,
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
import { TrackedLink } from "@/components/TrackedLink";
import { trackToolEvent } from "@/lib/tool-analytics";
import {
  DEFAULT_COMBINE_GPX_OPTIONS,
  GpxCombinerError,
  MAX_GPX_COMBINE_FILES,
  analyzeGpxSegmentGaps,
  combineGpxFiles,
  createSampleSplitGpxFiles,
  parseGpxFile,
  sortGpxSegmentsChronologically,
  type CombineGpxOptions,
  type CombinedGpxResult,
  type GpxOverlapHandling,
  type GpxSegmentMode,
  type ParsedGpxFile,
} from "@/lib/gpx-combiner";
import styles from "./combine-gpx-files.module.css";

const SEGMENT_TONES = [
  "var(--brand)",
  "var(--chart-planned)",
  "var(--chart-warning)",
  "var(--chart-fitness)",
  "var(--chart-fatigue)",
  "var(--chart-actual)",
] as const;

function segmentTone(index: number): string {
  return SEGMENT_TONES[index % SEGMENT_TONES.length];
}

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

function formatDistanceDual(meters: number): string {
  if (!Number.isFinite(meters) || meters <= 0) return "0.00 km (0.00 mi)";
  const km = meters / 1000;
  const mi = meters / 1609.344;
  return `${km.toFixed(2)} km (${mi.toFixed(2)} mi)`;
}

function formatShortDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters <= 0) return "0.00 km";
  return `${(meters / 1000).toFixed(2)} km`;
}

function formatElevationDual(meters: number): string {
  if (!Number.isFinite(meters) || meters <= 0) return "0 m (0 ft)";
  const ft = meters * 3.28084;
  return `${Math.round(meters).toLocaleString("en-US")} m (${Math.round(ft).toLocaleString("en-US")} ft)`;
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

async function readFileAsText(file: File): Promise<string> {
  if (typeof file.text === "function") {
    return file.text();
  }
  return new Response(file).text();
}

function downloadGpxXml(xml: string, fileName: string) {
  const blob = new Blob([xml], { type: "application/gpx+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function CombineGpxFilesClient() {
  const t = useTranslations("combineGpxFiles.client");
  const [files, setFiles] = useState<ParsedGpxFile[]>([]);
  const [options, setOptions] = useState<CombineGpxOptions>(
    DEFAULT_COMBINE_GPX_OPTIONS,
  );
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

  const formatCombinerError = useCallback(
    (err: unknown, fallbackFileName?: string): string => {
      if (err instanceof GpxCombinerError) {
        const name = err.fileName ?? fallbackFileName ?? "";
        switch (err.code) {
          case "file_too_large":
            return t("errors.fileTooLarge", {
              fileName: name,
              maxMb: err.maxMb ?? 25,
            });
          case "empty_file":
            return t("errors.emptyFile", { fileName: name });
          case "invalid_xml":
            return t("errors.invalidXml", { fileName: name });
          case "no_trackpoints":
            return t("errors.noTrackpoints", { fileName: name });
          case "too_few_files":
            return t("errors.tooFewFiles");
          case "no_points_after_merge":
            return t("errors.noPointsAfterMerge");
        }
      }
      return fallbackFileName
        ? t("errors.parseFallback", { fileName: fallbackFileName })
        : t("errors.combineFallback");
    },
    [t],
  );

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

  const handleFiles = useCallback(
    async (fileList: FileList | File[], method: "drop" | "picker") => {
      const incoming = Array.from(fileList);
      if (incoming.length === 0) return;

      setIsLoadingFiles(true);
      setError(null);
      try {
        const isReplacingSample = inputOrigin === "example";
        const currentUserCount = isReplacingSample ? 0 : files.length;
        const remainingSlots = MAX_GPX_COMBINE_FILES - currentUserCount;
        if (remainingSlots <= 0) {
          setError(t("errors.maxFiles", { max: MAX_GPX_COMBINE_FILES }));
          return;
        }

        const slice = incoming.slice(0, remainingSlots);
        const parsedBatch: ParsedGpxFile[] = [];
        const errors: string[] = [];

        for (const file of slice) {
          try {
            const xml = await readFileAsText(file);
            const parsed = parseGpxFile(file.name, xml);
            parsedBatch.push(parsed);
          } catch (err) {
            errors.push(formatCombinerError(err, file.name));
          }
        }

        if (parsedBatch.length > 0) {
          setInputOrigin("user");
          setFiles((prev) => {
            const nextList = isReplacingSample
              ? parsedBatch
              : [...prev, ...parsedBatch];
            const allTimestamped = nextList.every((item) => item.hasTimestamps);
            return allTimestamped
              ? sortGpxSegmentsChronologically(nextList)
              : nextList;
          });
          trackToolEvent("tool_file_selected", "activity_file_converter", {
            action: "combine_gpx_files",
            input_method: method,
            source_format: "gpx",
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
            action: "combine_gpx_files",
            error_code: "parse_failed",
          });
        }
      } catch (err) {
        setError(formatCombinerError(err));
      } finally {
        setIsLoadingFiles(false);
      }
    },
    [announce, files.length, formatCombinerError, inputOrigin, t],
  );

  const handleLoadSample = useCallback(() => {
    setError(null);
    try {
      const samples = createSampleSplitGpxFiles();
      const parsed = samples.map((sample, index) =>
        parseGpxFile(
          sample.fileName,
          sample.content,
          `sample-gpx-part-${index + 1}`,
        ),
      );
      setInputOrigin("example");
      setFiles(sortGpxSegmentsChronologically(parsed));
      setOptions(DEFAULT_COMBINE_GPX_OPTIONS);
      trackToolEvent("tool_started", "activity_file_converter", {
        action: "combine_gpx_files_sample",
        input_origin: "example",
      });
      announce(t("announcements.loadedSample"));
    } catch {
      setError(t("errors.sampleFallback"));
    }
  }, [announce, t]);

  const moveFile = useCallback(
    (index: number, direction: -1 | 1) => {
      const nextIndex = index + direction;
      if (nextIndex < 0 || nextIndex >= files.length) return;
      const moved = files[index];
      const updated = [...files];
      updated.splice(index, 1);
      updated.splice(nextIndex, 0, moved);
      setFiles(updated);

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
    [announce, files, t],
  );

  const handleSortByTimestamp = useCallback(() => {
    if (files.length < 2) return;
    setFiles((prev) => sortGpxSegmentsChronologically(prev));
    announce(t("announcements.sortedByTimestamp", { count: files.length }));
  }, [announce, files.length, t]);

  const handleRemoveFile = useCallback(
    (id: string) => {
      const target = files.find((item) => item.id === id);
      setFiles((prev) => prev.filter((item) => item.id !== id));
      setError(null);
      if (target) {
        announce(t("announcements.removedFile", { fileName: target.fileName }));
      }
    },
    [announce, files, t],
  );

  const handleClearAll = useCallback(() => {
    setFiles([]);
    setInputOrigin("user");
    setError(null);
    announce(t("announcements.clearedAll"));
  }, [announce, t]);

  const handleRowDrop = useCallback(
    (targetIndex: number) => {
      if (dragIndex === null || dragIndex === targetIndex) {
        setDragIndex(null);
        setDragOverIndex(null);
        return;
      }
      const moved = files[dragIndex];
      const updated = [...files];
      updated.splice(dragIndex, 1);
      updated.splice(targetIndex, 0, moved);
      setFiles(updated);
      setDragIndex(null);
      setDragOverIndex(null);
      announce(
        t("announcements.movedSegment", {
          fileName: moved.fileName,
          position: targetIndex + 1,
          total: updated.length,
        }),
      );
    },
    [announce, dragIndex, files, t],
  );

  const gaps = useMemo(() => analyzeGpxSegmentGaps(files), [files]);
  const timestampedCount = useMemo(
    () => files.filter((f) => f.hasTimestamps).length,
    [files],
  );

  const combinedState = useMemo<{
    result: CombinedGpxResult | null;
    error: string | null;
  }>(() => {
    if (files.length < 2) {
      return { result: null, error: null };
    }
    try {
      const result = combineGpxFiles(files, options);
      return { result, error: null };
    } catch (err) {
      return {
        result: null,
        error: formatCombinerError(err),
      };
    }
  }, [files, formatCombinerError, options]);

  const handleDownload = useCallback(() => {
    if (!combinedState.result) return;
    downloadGpxXml(combinedState.result.xml, combinedState.result.fileName);
    trackToolEvent("tool_exported", "activity_file_converter", {
      action: "combine_gpx_files",
      input_origin: inputOrigin,
      source_format: "gpx",
      output_format: "gpx",
      export_format: "gpx",
    });
    announce(
      t("announcements.downloadedFile", {
        fileName: combinedState.result.fileName,
        points:
          combinedState.result.summary.totalPoints.toLocaleString("en-US"),
      }),
    );
  }, [announce, combinedState.result, inputOrigin, t]);

  const onDropZoneDragOver = (event: DragEvent<HTMLButtonElement>) => {
    event.preventDefault();
    setIsDropActive(true);
  };

  const onDropZoneDragLeave = () => {
    setIsDropActive(false);
  };

  const onDropZoneDrop = (event: DragEvent<HTMLButtonElement>) => {
    event.preventDefault();
    setIsDropActive(false);
    if (event.dataTransfer.files?.length) {
      void handleFiles(event.dataTransfer.files, "drop");
    }
  };

  const setSegmentMode = (segmentMode: GpxSegmentMode) =>
    setOptions((prev) => ({ ...prev, segmentMode }));
  const setOverlapHandling = (overlapHandling: GpxOverlapHandling) =>
    setOptions((prev) => ({ ...prev, overlapHandling }));

  const activeError = error ?? combinedState.error;
  const preview = combinedState.result?.preview ?? null;
  const summary = combinedState.result?.summary ?? null;

  const detectedSensorBadges = useMemo(() => {
    if (!summary) return [];
    const badges: string[] = [];
    if (summary.extensions.heartRate) badges.push(t("sensorHr"));
    if (summary.extensions.power) badges.push(t("sensorPower"));
    if (summary.extensions.cadence) badges.push(t("sensorCadence"));
    if (summary.extensions.elevation) badges.push(t("sensorElevation"));
    if (summary.extensions.temperature) badges.push(t("sensorTemp"));
    return badges;
  }, [summary, t]);

  return (
    <div className={styles.workbench}>
      <p
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className={styles.srOnly}
      >
        {liveStatus}
      </p>

      {/* Left Column: Upload, Reordering & Route Preview */}
      <section aria-labelledby="gpx-files-heading" className={styles.panel}>
        <div className={styles.panelHead}>
          <div>
            <h2 id="gpx-files-heading" className={styles.panelTitle}>
              {t("filesSectionTitle")}
            </h2>
            <p className={styles.panelMeta}>{t("filesSectionMeta")}</p>
          </div>
          <ToolActionButton
            type="button"
            intent="secondary"
            disabled={isLoadingFiles}
            onClick={handleLoadSample}
          >
            <Sparkles aria-hidden="true" className="size-3.5" />
            {t("trySample")}
          </ToolActionButton>
        </div>

        <input
          ref={fileInputRef}
          id="combine-gpx-file-input"
          type="file"
          accept=".gpx,application/gpx+xml,application/xml,text/xml"
          multiple
          className={styles.srOnly}
          onChange={(event) => {
            if (event.target.files?.length) {
              void handleFiles(event.target.files, "picker");
              event.target.value = "";
            }
          }}
        />

        <button
          type="button"
          className={styles.dropzone}
          data-dragging={isDropActive ? "true" : "false"}
          aria-label={t("dropzoneAria")}
          onClick={() => fileInputRef.current?.click()}
          onDragOver={onDropZoneDragOver}
          onDragLeave={onDropZoneDragLeave}
          onDrop={onDropZoneDrop}
        >
          <span className={styles.dropzoneIcon} aria-hidden="true">
            {isLoadingFiles ? (
              <Loader2 className="size-5 animate-spin" />
            ) : (
              <Upload className="size-5" />
            )}
          </span>
          <span className={styles.dropzoneLead}>
            <span className={styles.dropzoneAction}>{t("chooseFiles")}</span>
            <span>{t("dropRest")}</span>
          </span>
          <span className={styles.dropzoneHint}>{t("dropHint")}</span>
        </button>

        {activeError ? (
          <div role="alert" className={styles.alertBox}>
            <AlertTriangle
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-[var(--destructive)]"
            />
            <span>{activeError}</span>
          </div>
        ) : null}

        {files.length > 0 ? (
          <>
            <div className={styles.toolbarRow}>
              <span className={styles.panelMeta}>
                {t("queuedCount", { count: files.length })}
                {files.length === 1 ? t("addMoreHint") : ""}
              </span>
              <div className={styles.toolbarGroup}>
                <ToolActionButton
                  type="button"
                  intent="quiet"
                  disabled={files.length < 2 || timestampedCount < 2}
                  onClick={handleSortByTimestamp}
                >
                  <ArrowUpDown aria-hidden="true" className="size-3.5" />
                  {t("sortByTimestamp")}
                </ToolActionButton>
                <ToolActionButton
                  type="button"
                  intent="quiet"
                  onClick={handleClearAll}
                >
                  <RotateCcw aria-hidden="true" className="size-3.5" />
                  {t("clearAll")}
                </ToolActionButton>
              </div>
            </div>

            <ol
              role="list"
              aria-label={t("segmentListAria")}
              className={styles.segmentList}
            >
              {files.map((item, index) => {
                const gapAfter = gaps[index];
                const tone = segmentTone(index);
                return (
                  <li key={item.id} className={styles.segmentWrapper}>
                    <div
                      draggable
                      className={styles.segmentItem}
                      data-dragging={dragIndex === index ? "true" : "false"}
                      data-drag-over={
                        dragOverIndex === index && dragIndex !== index
                          ? "true"
                          : "false"
                      }
                      onDragStart={() => setDragIndex(index)}
                      onDragOver={(event) => {
                        event.preventDefault();
                        if (dragOverIndex !== index) setDragOverIndex(index);
                      }}
                      onDrop={(event) => {
                        event.preventDefault();
                        handleRowDrop(index);
                      }}
                      onDragEnd={() => {
                        setDragIndex(null);
                        setDragOverIndex(null);
                      }}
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
                          <span className={styles.orderBadge}>{index + 1}</span>
                          <span
                            aria-hidden="true"
                            className={styles.colorDot}
                            style={{ backgroundColor: tone }}
                          />
                          <span className={styles.fileName}>
                            {item.fileName}
                          </span>
                          {!item.hasTimestamps ? (
                            <span className={styles.metaBadge}>
                              {t("timelessBadge")}
                            </span>
                          ) : null}
                        </div>

                        <div className={styles.segmentStats}>
                          <span>{formatShortDistance(item.distanceMeters)}</span>
                          {item.extensions.elevation ? (
                            <span>
                              +{Math.round(item.elevationGainMeters)} m
                            </span>
                          ) : null}
                          <span>
                            {t("pointsCount", {
                              count: item.pointCount.toLocaleString("en-US"),
                            })}
                          </span>
                          <span>
                            {t("segmentsCount", {
                              count: item.trackSegments.length,
                            })}
                          </span>
                          {item.startTimeMs !== null &&
                          item.endTimeMs !== null ? (
                            <span>
                              {formatTimestampRange(
                                item.startTimeMs,
                                item.endTimeMs,
                              )}
                            </span>
                          ) : null}
                        </div>
                      </div>

                      <div className={styles.segmentControls}>
                        <button
                          ref={(node) => {
                            buttonRefs.current.set(`${item.id}-up`, node);
                          }}
                          type="button"
                          className={styles.iconButton}
                          disabled={index === 0}
                          aria-label={t("moveUpAria", {
                            fileName: item.fileName,
                          })}
                          onClick={() => moveFile(index, -1)}
                        >
                          <ArrowUp aria-hidden="true" className="size-3.5" />
                        </button>
                        <button
                          ref={(node) => {
                            buttonRefs.current.set(`${item.id}-down`, node);
                          }}
                          type="button"
                          className={styles.iconButton}
                          disabled={index === files.length - 1}
                          aria-label={t("moveDownAria", {
                            fileName: item.fileName,
                          })}
                          onClick={() => moveFile(index, 1)}
                        >
                          <ArrowDown aria-hidden="true" className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          className={`${styles.iconButton} ${styles.removeButton}`}
                          aria-label={t("removeAria", {
                            fileName: item.fileName,
                          })}
                          onClick={() => handleRemoveFile(item.id)}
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
                        {gapAfter.status === "overlap" &&
                        gapAfter.gapMs !== null ? (
                          <>
                            <AlertTriangle
                              aria-hidden="true"
                              className="size-3.5 shrink-0 text-[var(--destructive)]"
                            />
                            <span>
                              {t("overlapPrefix")}
                              <strong>−{formatGapMs(gapAfter.gapMs)}</strong>
                              {options.overlapHandling === "trim"
                                ? t("overlapWillTrim")
                                : t("overlapWillKeep")}
                            </span>
                          </>
                        ) : gapAfter.status === "timeless" ? (
                          <span>{t("timelessTransition")}</span>
                        ) : gapAfter.status === "contiguous" &&
                          gapAfter.gapMs !== null ? (
                          <span>
                            {t("contiguousTransition", {
                              duration: formatGapMs(gapAfter.gapMs),
                            })}
                          </span>
                        ) : gapAfter.gapMs !== null ? (
                          <span>
                            {t("gapPrefix")}
                            <strong>+{formatGapMs(gapAfter.gapMs)}</strong>
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ol>

            {/* Lightweight SVG Route Map Preview */}
            {preview && preview.polylines.length > 0 && summary ? (
              <div className={styles.routePreviewCard}>
                <figure className={styles.routePreviewFigure}>
                  <div className={styles.routeSvgFrame}>
                    <svg
                      role="img"
                      viewBox={`0 0 ${preview.width} ${preview.height}`}
                      className={styles.routeSvg}
                      aria-label={t("routeMapAria", {
                        count: summary.fileCount,
                        distance: formatDistanceDual(summary.distanceMeters),
                      })}
                    >
                      <title>
                        {t("routeMapAria", {
                          count: summary.fileCount,
                          distance: formatDistanceDual(summary.distanceMeters),
                        })}
                      </title>
                      {preview.polylines.map((line) => (
                        <polyline
                          key={line.fileId}
                          points={line.pointsAttr}
                          fill="none"
                          stroke={segmentTone(line.colorIndex)}
                          strokeWidth="4"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      ))}
                      {preview.startPoint ? (
                        <g>
                          <circle
                            cx={preview.startPoint.x}
                            cy={preview.startPoint.y}
                            r="7"
                            fill="var(--brand)"
                            stroke="var(--card)"
                            strokeWidth="2.5"
                          />
                        </g>
                      ) : null}
                      {preview.endPoint ? (
                        <g>
                          <circle
                            cx={preview.endPoint.x}
                            cy={preview.endPoint.y}
                            r="7"
                            fill="var(--foreground)"
                            stroke="var(--card)"
                            strokeWidth="2.5"
                          />
                        </g>
                      ) : null}
                    </svg>
                  </div>

                  <div className={styles.routeLegend}>
                    {preview.polylines.map((line) => (
                      <span
                        key={line.fileId}
                        className={styles.routeLegendItem}
                      >
                        <span
                          aria-hidden="true"
                          className={styles.colorDot}
                          style={{
                            backgroundColor: segmentTone(line.colorIndex),
                          }}
                        />
                        <span className={styles.routeLegendName}>
                          {line.colorIndex + 1}. {line.fileName}
                        </span>
                      </span>
                    ))}
                  </div>

                  <figcaption className={styles.routeCaption}>
                    {t("routeMapFigureCaption", {
                      count: summary.fileCount,
                    })}
                  </figcaption>
                </figure>
              </div>
            ) : null}
          </>
        ) : (
          <div className={styles.emptyState}>
            {t("emptyStateBefore")}
            <code>{t("emptyStateCode")}</code>
            {t("emptyStateMiddle")}
            <strong>{t("emptyStateStrong")}</strong>
            {t("emptyStateAfter")}
          </div>
        )}
      </section>

      {/* Right Column: Live Stats, Primary Export & Collapsible Merge Options */}
      <aside aria-labelledby="gpx-options-heading" className={styles.rightColumn}>
        <div className={styles.summaryCard}>
          <div className={styles.summaryHead}>
            <span className={styles.panelTitle}>{t("previewTitle")}</span>
            {summary ? (
              <span className={styles.statusBadge}>
                <CheckCircle2 aria-hidden="true" className="size-3.5" />
                {t("outputSegmentsSummary", {
                  count: summary.trackSegmentCount,
                })}
              </span>
            ) : null}
          </div>

          {summary ? (
            <>
              <div className={styles.metricGrid}>
                <div className={styles.metricCell}>
                  <span className={styles.metricLabel}>
                    {t("metricDistance")}
                  </span>
                  <span className={styles.metricValue}>
                    {formatDistanceDual(summary.distanceMeters)}
                  </span>
                </div>
                <div className={styles.metricCell}>
                  <span className={styles.metricLabel}>
                    {t("metricElevation")}
                  </span>
                  <span className={styles.metricValue}>
                    {formatElevationDual(summary.elevationGainMeters)}
                  </span>
                </div>
                <div className={styles.metricCell}>
                  <span className={styles.metricLabel}>
                    {t("metricPoints")}
                  </span>
                  <span className={styles.metricValue}>
                    {summary.totalPoints.toLocaleString("en-US")}
                  </span>
                </div>
                <div className={styles.metricCell}>
                  <span className={styles.metricLabel}>
                    {t("metricDuration")}
                  </span>
                  <span className={styles.metricValue}>
                    {summary.elapsedSeconds !== null
                      ? formatDuration(summary.elapsedSeconds)
                      : t("durationTimeless")}
                  </span>
                </div>
              </div>

              <div className={styles.sensorRow}>
                <span className={styles.sensorLabel}>
                  {t("detectedSensorsLabel")}:
                </span>
                {detectedSensorBadges.length > 0 ? (
                  detectedSensorBadges.map((badge) => (
                    <span key={badge} className={styles.sensorBadge}>
                      {badge}
                    </span>
                  ))
                ) : (
                  <span className={styles.sensorBadgeMuted}>
                    {t("sensorCoordsOnly")}
                  </span>
                )}
              </div>

              {summary.trimmedOverlapCount > 0 ? (
                <div className={styles.noticeStrip}>
                  {t("trimmedSummary", {
                    count: summary.trimmedOverlapCount,
                  })}
                </div>
              ) : null}
            </>
          ) : (
            <div className={styles.summaryEmpty}>
              <p className={styles.panelMeta}>{t("optionsSectionMeta")}</p>
            </div>
          )}

          <ToolActionButton
            type="button"
            intent="primary"
            fullWidth
            disabled={!combinedState.result}
            onClick={handleDownload}
          >
            <Download aria-hidden="true" className="size-4" />
            {combinedState.result ? t("downloadButton") : t("addMoreButton")}
          </ToolActionButton>

          <div className={styles.postExportCta}>
            <span>{t("postExportPrompt")}</span>
            <TrackedLink
              href="/gpx-to-fit"
              eventName="related_tool_clicked"
              eventProperties={{
                href: "/gpx-to-fit",
                label: t("postExportLinkLabel"),
                location: "combine_gpx_files_post_export",
              }}
              className={styles.postExportLink}
            >
              <span>{t("postExportLinkLabel")}</span>
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </TrackedLink>
          </div>
        </div>

        <details className={styles.optionsDisclosure}>
          <summary className={styles.optionsSummary}>
            <div>
              <h2 id="gpx-options-heading" className={styles.panelTitle}>
                {t("optionsSectionTitle")}
              </h2>
            </div>
            <span className={styles.disclosureCaret} aria-hidden="true">
              +
            </span>
          </summary>

          <div className={styles.optionsBody}>
            <div className={styles.optionsForm}>
              {/* Optional editable merged track <name> */}
              <div className={styles.fieldGroup}>
                <label htmlFor="opt-gpx-track-name" className={styles.fieldLabel}>
                  {t("trackNameLabel")}
                </label>
                <span id="opt-gpx-track-name-hint" className={styles.fieldHint}>
                  {t("trackNameHint")}
                </span>
                <input
                  id="opt-gpx-track-name"
                  type="text"
                  className={styles.textInput}
                  placeholder={t("trackNamePlaceholder")}
                  aria-describedby="opt-gpx-track-name-hint"
                  value={options.trackName}
                  onChange={(event) =>
                    setOptions((prev) => ({
                      ...prev,
                      trackName: event.target.value,
                    }))
                  }
                />
              </div>

              {/* Segment Mode */}
              <fieldset className={styles.optionGroup}>
                <legend className={styles.optionLegend}>
                  {t("segmentModeLegend")}
                </legend>
                <label className={styles.choiceCard} htmlFor="opt-seg-single">
                  <input
                    id="opt-seg-single"
                    type="radio"
                    name="gpxSegmentMode"
                    className={styles.choiceInput}
                    checked={options.segmentMode === "single"}
                    onChange={() => setSegmentMode("single")}
                  />
                  <span className={styles.choiceText}>
                    <span className={styles.choiceTitle}>
                      {t("singleSegmentTitle")}
                    </span>
                    <span className={styles.choiceDesc}>
                      {t("singleSegmentDesc")}
                    </span>
                  </span>
                </label>

                <label className={styles.choiceCard} htmlFor="opt-seg-separate">
                  <input
                    id="opt-seg-separate"
                    type="radio"
                    name="gpxSegmentMode"
                    className={styles.choiceInput}
                    checked={options.segmentMode === "separate"}
                    onChange={() => setSegmentMode("separate")}
                  />
                  <span className={styles.choiceText}>
                    <span className={styles.choiceTitle}>
                      {t("separateSegmentTitle")}
                    </span>
                    <span className={styles.choiceDesc}>
                      {t("separateSegmentDesc")}
                    </span>
                  </span>
                </label>
              </fieldset>

              {/* Overlap Handling */}
              <fieldset className={styles.optionGroup}>
                <legend className={styles.optionLegend}>
                  {t("overlapLegend")}
                </legend>
                <label className={styles.choiceCard} htmlFor="opt-overlap-trim">
                  <input
                    id="opt-overlap-trim"
                    type="radio"
                    name="gpxOverlapHandling"
                    className={styles.choiceInput}
                    checked={options.overlapHandling === "trim"}
                    onChange={() => setOverlapHandling("trim")}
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

                <label className={styles.choiceCard} htmlFor="opt-overlap-keep">
                  <input
                    id="opt-overlap-keep"
                    type="radio"
                    name="gpxOverlapHandling"
                    className={styles.choiceInput}
                    checked={options.overlapHandling === "keep"}
                    onChange={() => setOverlapHandling("keep")}
                  />
                  <span className={styles.choiceText}>
                    <span className={styles.choiceTitle}>
                      {t("keepOverlapTitle")}
                    </span>
                    <span className={styles.choiceDesc}>
                      {t("keepOverlapDesc")}
                    </span>
                  </span>
                </label>
              </fieldset>

              {/* Preserve Extensions */}
              <fieldset className={styles.optionGroup}>
                <legend className={styles.optionLegend}>
                  {t("extensionsLegend")}
                </legend>
                <label
                  className={styles.choiceCard}
                  htmlFor="opt-preserve-extensions"
                >
                  <input
                    id="opt-preserve-extensions"
                    type="checkbox"
                    className={styles.choiceInput}
                    checked={options.preserveExtensions}
                    onChange={(event) =>
                      setOptions((prev) => ({
                        ...prev,
                        preserveExtensions: event.target.checked,
                      }))
                    }
                  />
                  <span className={styles.choiceText}>
                    <span className={styles.choiceTitle}>
                      {t("preserveExtensionsTitle")}
                    </span>
                    <span className={styles.choiceDesc}>
                      {t("preserveExtensionsDesc")}
                    </span>
                  </span>
                </label>
              </fieldset>
            </div>
          </div>
        </details>
      </aside>
    </div>
  );
}
