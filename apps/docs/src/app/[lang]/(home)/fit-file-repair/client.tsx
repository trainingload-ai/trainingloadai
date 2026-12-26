"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type DragEvent,
} from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileWarning,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Upload,
  Wrench,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { ToolActionButton } from "@/components/ToolActionButton";
import { trackToolEvent } from "@/lib/tool-analytics";
import type {
  FitDiagnosticIssue,
  FitRepairErrorCode,
  FitRepairOptions,
  ParsedCorruptFit,
  RepairedFitResult,
} from "@/lib/fit-repair";
import styles from "./fit-file-repair.module.css";

type FitRepairModule = typeof import("@/lib/fit-repair");

const DEFAULT_OPTIONS: FitRepairOptions = {
  removeInvalidTimestamps: true,
  removeGpsSpikes: true,
  stripSensorSpikes: true,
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

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function downloadBinaryFit(bytes: Uint8Array, fileName: string) {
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
  URL.revokeObjectURL(url);
}

export function FitFileRepairClient() {
  const t = useTranslations("fitFileRepair.client");
  const [parsed, setParsed] = useState<ParsedCorruptFit | null>(null);
  const [repairedResult, setRepairedResult] =
    useState<RepairedFitResult | null>(null);
  const [options, setOptions] = useState<FitRepairOptions>(DEFAULT_OPTIONS);
  const [inputOrigin, setInputOrigin] = useState<"example" | "user">("user");
  const [isLoading, setIsLoading] = useState(false);
  const [isDropActive, setIsDropActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [liveStatus, setLiveStatus] = useState("");

  const repairModRef = useRef<FitRepairModule | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const liveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const announce = useCallback((message: string) => {
    if (liveTimerRef.current) {
      clearTimeout(liveTimerRef.current);
      liveTimerRef.current = null;
    }
    setLiveStatus(message);
  }, []);

  useEffect(() => {
    return () => {
      if (liveTimerRef.current) clearTimeout(liveTimerRef.current);
    };
  }, []);

  const ensureRepairModule = useCallback(async (): Promise<FitRepairModule> => {
    if (repairModRef.current) return repairModRef.current;
    const loaded = await import("@/lib/fit-repair");
    repairModRef.current = loaded;
    return loaded;
  }, []);

  const mapRepairError = useCallback(
    (err: unknown, mod?: FitRepairModule): string => {
      const code =
        mod && err instanceof mod.FitRepairError
          ? err.code
          : err &&
              typeof err === "object" &&
              "code" in err &&
              typeof (err as { code?: unknown }).code === "string"
            ? ((err as { code: string }).code as FitRepairErrorCode)
            : null;

      if (
        code === "EMPTY_FILE" ||
        code === "FILE_TOO_LARGE" ||
        code === "NOT_FIT_FILE" ||
        code === "NO_RECOVERABLE_DATA"
      ) {
        return t(`errors.${code}`);
      }
      return t("errors.unknown");
    },
    [t],
  );

  const handleFile = useCallback(
    async (file: File, method: "drop" | "picker") => {
      setIsLoading(true);
      setError(null);
      trackToolEvent("tool_started", "activity_file_converter", {
        action: "fit_file_repair",
        input_method: method,
        input_origin: "user",
      });
      const wasSample = inputOrigin === "example" && parsed != null;
      let mod: FitRepairModule | undefined;
      try {
        mod = await ensureRepairModule();
        const buffer = await file.arrayBuffer();
        const nextParsed = mod.inspectAndParseFitFile(file.name, buffer);
        const nextResult = mod.repairParsedFit(nextParsed, options);
        setInputOrigin("user");
        setParsed(nextParsed);
        setRepairedResult(nextResult);
        trackToolEvent("tool_file_selected", "activity_file_converter", {
          action: "fit_file_repair",
          input_method: method,
          source_format: "fit",
          status: "repaired",
        });
        trackToolEvent("tool_completed", "activity_file_converter", {
          action: "fit_file_repair",
          input_origin: "user",
          output_format: "fit",
        });
        announce(
          wasSample
            ? t("announcements.replacedSample", {
                fileName: file.name,
                records:
                  nextResult.summary.repairedRecordCount.toLocaleString(),
              })
            : t("announcements.repairedFile", {
                fileName: file.name,
                records:
                  nextResult.summary.repairedRecordCount.toLocaleString(),
                rate: nextResult.summary.recoveryRatePct.toFixed(1),
              }),
        );
      } catch (err) {
        setError(mapRepairError(err, mod));
        trackToolEvent("tool_failed", "activity_file_converter", {
          action: "fit_file_repair",
          input_origin: "user",
          error_code: "parse_failed",
        });
      } finally {
        setIsLoading(false);
      }
    },
    [
      announce,
      ensureRepairModule,
      inputOrigin,
      mapRepairError,
      options,
      parsed,
      t,
    ],
  );

  const handleLoadSample = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    let mod: FitRepairModule | undefined;
    trackToolEvent("tool_started", "activity_file_converter", {
      action: "fit_file_repair_sample",
      input_origin: "example",
    });
    try {
      mod = await ensureRepairModule();
      const sample = mod.createSampleCorruptFitFile();
      const nextParsed = mod.inspectAndParseFitFile(
        sample.fileName,
        sample.buffer,
      );
      const nextResult = mod.repairParsedFit(nextParsed, DEFAULT_OPTIONS);
      setOptions(DEFAULT_OPTIONS);
      setInputOrigin("example");
      setParsed(nextParsed);
      setRepairedResult(nextResult);
      trackToolEvent("tool_completed", "activity_file_converter", {
        action: "fit_file_repair_sample",
        input_origin: "example",
      });
      announce(
        t("announcements.loadedSample", {
          fixed: nextResult.summary.fixedIssueCount,
        }),
      );
    } catch (err) {
      setError(mapRepairError(err, mod));
      trackToolEvent("tool_failed", "activity_file_converter", {
        action: "fit_file_repair_sample",
        input_origin: "example",
        error_code: "parse_failed",
      });
    } finally {
      setIsLoading(false);
    }
  }, [announce, ensureRepairModule, mapRepairError, t]);

  const handleClear = useCallback(() => {
    setParsed(null);
    setRepairedResult(null);
    setError(null);
    setInputOrigin("user");
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
    announce(t("announcements.cleared"));
  }, [announce, t]);

  const handleToggleOption = useCallback(
    (key: keyof FitRepairOptions) => {
      const nextOptions: FitRepairOptions = {
        ...options,
        [key]: !options[key],
      };
      setOptions(nextOptions);
      if (parsed && repairModRef.current) {
        try {
          const nextResult = repairModRef.current.repairParsedFit(
            parsed,
            nextOptions,
          );
          setError(null);
          setRepairedResult(nextResult);
          announce(
            t("announcements.optionsUpdated", {
              fixed: nextResult.summary.fixedIssueCount,
              total: nextResult.summary.totalIssueCount,
            }),
          );
        } catch (err) {
          setRepairedResult(null);
          setError(mapRepairError(err, repairModRef.current));
        }
      }
    },
    [announce, mapRepairError, options, parsed, t],
  );

  const handleDownload = useCallback(() => {
    if (!repairedResult) return;
    downloadBinaryFit(
      repairedResult.bytes,
      repairedResult.summary.outputFileName,
    );
    trackToolEvent("tool_exported", "activity_file_converter", {
      action: "fit_file_repair_download",
      output_format: "fit",
      input_origin: inputOrigin,
    });
    announce(
      t("announcements.downloaded", {
        fileName: repairedResult.summary.outputFileName,
      }),
    );
  }, [announce, inputOrigin, repairedResult, t]);

  const onDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      setIsDropActive(false);
      const file = event.dataTransfer.files?.[0];
      if (file) {
        void handleFile(file, "drop");
      }
    },
    [handleFile],
  );

  const renderIssueExplanation = (issue: FitDiagnosticIssue): string => {
    switch (issue.code) {
      case "TRUNCATED_TAIL":
        if (issue.details?.unclosedHeader) {
          return t("diagnostics.issues.TRUNCATED_TAIL.unclosedExplanation", {
            actualBytes: (issue.details?.actualBytes ?? 0).toLocaleString(),
          });
        }
        return t("diagnostics.issues.TRUNCATED_TAIL.explanation", {
          actualBytes: (issue.details?.actualBytes ?? 0).toLocaleString(),
          declaredBytes: (issue.details?.declaredBytes ?? 0).toLocaleString(),
        });
      case "INVALID_TIMESTAMPS":
        return t("diagnostics.issues.INVALID_TIMESTAMPS.explanation", {
          count: issue.count,
        });
      case "GPS_SPIKES":
        return t("diagnostics.issues.GPS_SPIKES.explanation", {
          count: issue.count,
        });
      case "SENSOR_SPIKES":
        return t("diagnostics.issues.SENSOR_SPIKES.explanation", {
          hrSpikes: issue.details?.hrSpikes ?? 0,
          powerSpikes: issue.details?.powerSpikes ?? 0,
        });
      default:
        return t(`diagnostics.issues.${issue.code}.explanation`);
    }
  };

  const summary = repairedResult?.summary ?? null;
  const unfixedCount = summary
    ? summary.totalIssueCount - summary.fixedIssueCount
    : 0;

  return (
    <section
      id="repair-tool"
      aria-label={t("upload.sectionTitle")}
      className={styles.workbench}
    >
      <div className={styles.srOnly} aria-live="polite" role="status">
        {liveStatus}
      </div>

      <div className={styles.leftColumn}>
        <div className={styles.panel}>
          <div className={styles.panelHead}>
            <div>
              <h2 className={styles.panelTitle}>{t("upload.sectionTitle")}</h2>
              <p className={styles.panelMeta}>{t("upload.sectionMeta")}</p>
            </div>
            <div className={styles.toolbarGroup}>
              <ToolActionButton
                intent="quiet"
                type="button"
                disabled={isLoading}
                onClick={handleLoadSample}
              >
                {isLoading ? (
                  <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                ) : (
                  <Sparkles aria-hidden="true" className="size-4" />
                )}
                {isLoading ? t("upload.loadingSample") : t("upload.loadSample")}
              </ToolActionButton>
              {parsed ? (
                <ToolActionButton
                  intent="quiet"
                  type="button"
                  disabled={isLoading}
                  onClick={handleClear}
                >
                  <RotateCcw aria-hidden="true" className="size-4" />
                  {t("upload.clear")}
                </ToolActionButton>
              ) : null}
            </div>
          </div>

          <input
            ref={fileInputRef}
            id="fit-repair-file-input"
            type="file"
            accept=".fit,application/octet-stream"
            className={styles.srOnly}
            aria-label={t("upload.dropzoneAria")}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) {
                void handleFile(file, "picker");
              }
              event.target.value = "";
            }}
          />

          <div
            role="button"
            tabIndex={0}
            aria-label={t("upload.dropzoneAria")}
            data-dragging={isDropActive ? "true" : "false"}
            className={styles.dropzone}
            onClick={() => fileInputRef.current?.click()}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            onDragOver={(event) => {
              event.preventDefault();
              setIsDropActive(true);
            }}
            onDragLeave={() => setIsDropActive(false)}
            onDrop={onDrop}
          >
            <div className={styles.dropzoneIcon}>
              {isLoading ? (
                <Loader2 aria-hidden="true" className="size-5 animate-spin" />
              ) : (
                <Upload aria-hidden="true" className="size-5" />
              )}
            </div>
            <div className={styles.dropzoneLead}>
              <span className={styles.dropzoneAction}>
                {parsed ? t("upload.replaceFile") : t("upload.pickButton")}
              </span>
              <span>{t("upload.dropRest")}</span>
            </div>
            <p className={styles.dropzoneHint}>
              {isLoading ? t("upload.processing") : t("upload.hint")}
            </p>
          </div>

          {parsed ? (
            <div className={styles.loadedFileBar} data-testid="loaded-fit-file">
              <div className={styles.loadedFileMeta}>
                <span className={styles.fileName}>{parsed.fileName}</span>
                <span className={styles.sportBadge}>{parsed.sport}</span>
              </div>
              <span className={styles.fileSizeMeta}>
                {formatBytes(parsed.fileSize)}
              </span>
            </div>
          ) : null}

          {parsed && inputOrigin === "example" ? (
            <div className={styles.sampleBanner} data-testid="sample-banner">
              {t("upload.sampleNotice")}
            </div>
          ) : null}

          {error ? (
            <div role="alert" className={styles.alertBox}>
              <AlertTriangle
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0"
              />
              <span>{error}</span>
            </div>
          ) : null}
        </div>

        <details className={styles.disclosurePanel}>
          <summary className={styles.disclosureSummary}>
            <h2 className={styles.panelTitle}>{t("options.title")}</h2>
            <span className={styles.disclosureCaret} aria-hidden="true">
              +
            </span>
          </summary>

          <div className={styles.disclosureBody}>
            <div className={styles.alwaysOnCard}>
              <div className={styles.alwaysOnHead}>
                <Wrench aria-hidden="true" className="size-4" />
                <span>{t("options.alwaysOnBadge")}</span>
              </div>
              <p className={styles.alwaysOnDesc}>{t("options.alwaysOnDesc")}</p>
            </div>

            <div className={styles.optionsForm}>
              <label
                htmlFor="opt-remove-timestamps"
                className={styles.choiceCard}
              >
                <input
                  id="opt-remove-timestamps"
                  type="checkbox"
                  checked={options.removeInvalidTimestamps}
                  onChange={() => handleToggleOption("removeInvalidTimestamps")}
                  className={styles.choiceInput}
                />
                <span className={styles.choiceText}>
                  <span className={styles.choiceTitle}>
                    {t("options.removeInvalidTimestampsTitle")}
                  </span>
                  <span className={styles.choiceDesc}>
                    {t("options.removeInvalidTimestampsDesc")}
                  </span>
                </span>
              </label>

              <label
                htmlFor="opt-remove-gps-spikes"
                className={styles.choiceCard}
              >
                <input
                  id="opt-remove-gps-spikes"
                  type="checkbox"
                  checked={options.removeGpsSpikes}
                  onChange={() => handleToggleOption("removeGpsSpikes")}
                  className={styles.choiceInput}
                />
                <span className={styles.choiceText}>
                  <span className={styles.choiceTitle}>
                    {t("options.removeGpsSpikesTitle")}
                  </span>
                  <span className={styles.choiceDesc}>
                    {t("options.removeGpsSpikesDesc")}
                  </span>
                </span>
              </label>

              <label
                htmlFor="opt-strip-sensor-spikes"
                className={styles.choiceCard}
              >
                <input
                  id="opt-strip-sensor-spikes"
                  type="checkbox"
                  checked={options.stripSensorSpikes}
                  onChange={() => handleToggleOption("stripSensorSpikes")}
                  className={styles.choiceInput}
                />
                <span className={styles.choiceText}>
                  <span className={styles.choiceTitle}>
                    {t("options.stripSensorSpikesTitle")}
                  </span>
                  <span className={styles.choiceDesc}>
                    {t("options.stripSensorSpikesDesc")}
                  </span>
                </span>
              </label>
            </div>
          </div>
        </details>

        {summary ? (
          <details
            className={styles.disclosurePanel}
            data-testid="diagnostic-report"
          >
            <summary className={styles.disclosureSummary}>
              <div className={styles.panelHead}>
                <h2 className={styles.panelTitle}>{t("diagnostics.title")}</h2>
                <span
                  className={styles.statusPill}
                  data-tone={
                    summary.totalIssueCount === 0 || unfixedCount === 0
                      ? "healthy"
                      : "warning"
                  }
                >
                  {summary.totalIssueCount === 0 ? (
                    <>
                      <CheckCircle2 aria-hidden="true" className="size-3.5" />
                      {t("diagnostics.healthyBadge")}
                    </>
                  ) : unfixedCount === 0 ? (
                    <>
                      <CheckCircle2 aria-hidden="true" className="size-3.5" />
                      {t("diagnostics.allFixedBadge", {
                        fixed: summary.fixedIssueCount,
                        total: summary.totalIssueCount,
                      })}
                    </>
                  ) : (
                    <>
                      <FileWarning aria-hidden="true" className="size-3.5" />
                      {t("diagnostics.partialFixedBadge", {
                        fixed: summary.fixedIssueCount,
                        total: summary.totalIssueCount,
                        remaining: unfixedCount,
                      })}
                    </>
                  )}
                </span>
              </div>
              <span className={styles.disclosureCaret} aria-hidden="true">
                +
              </span>
            </summary>

            <div className={styles.disclosureBody}>
              {summary.issues.length === 0 ? (
                <div className={styles.issueCard}>
                  <p className={styles.issueBody}>
                    {t("diagnostics.noIssuesBody")}
                  </p>
                </div>
              ) : (
                <ul role="list" className={styles.issueList}>
                  {summary.issues.map((issue) => (
                    <li
                      key={issue.code}
                      className={styles.issueCard}
                      data-issue-code={issue.code}
                    >
                      <div className={styles.issueHeader}>
                        <div className={styles.issueTitleRow}>
                          <span className={styles.issueTitle}>
                            {t(`diagnostics.issues.${issue.code}.label`)}
                          </span>
                          <span className={styles.issueTag}>
                            {issue.count === 1
                              ? t("diagnostics.issueCountSingular")
                              : t("diagnostics.issueCountPlural", {
                                  count: issue.count,
                                })}
                          </span>
                        </div>
                        <div className={styles.issueBadgeGroup}>
                          <span
                            className={styles.issueTag}
                            data-severity={issue.severity}
                          >
                            {issue.severity === "critical"
                              ? t("diagnostics.severityCritical")
                              : t("diagnostics.severityWarning")}
                          </span>
                          <span
                            className={styles.issueTag}
                            data-state={issue.fixed ? "fixed" : "skipped"}
                          >
                            {issue.fixed
                              ? t("diagnostics.statusFixed")
                              : t("diagnostics.statusSkipped")}
                          </span>
                        </div>
                      </div>
                      <p className={styles.issueBody}>
                        {renderIssueExplanation(issue)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </details>
        ) : null}
      </div>

      <aside className={styles.rightColumn} aria-label={t("summary.title")}>
        <div className={styles.summaryShell}>
          {summary ? (
            <div className={styles.summaryCard} data-testid="repaired-summary">
              <div className={styles.summaryHead}>
                <h2 className={styles.panelTitle}>{t("summary.title")}</h2>
                {summary.integrityPassed ? (
                  <span className={styles.crcBadge}>
                    <ShieldCheck aria-hidden="true" className="size-3.5" />
                    {t("summary.crcVerifiedBadge")}
                  </span>
                ) : null}
              </div>

              <div className={styles.heroMetricStrip}>
                <div className={styles.heroMetricCell}>
                  <span className={styles.metricLabel}>
                    {t("summary.rescuedRecords")}
                  </span>
                  <span className={styles.heroMetricValue}>
                    {summary.repairedRecordCount.toLocaleString()}
                  </span>
                  <span className={styles.heroMetricSub}>
                    {t("summary.recoveryRate")}:{" "}
                    {summary.recoveryRatePct.toFixed(1)}%
                  </span>
                </div>
                <div className={styles.heroMetricCell}>
                  <span className={styles.metricLabel}>
                    {t("summary.distance")}
                  </span>
                  <span className={styles.heroMetricValue}>
                    {summary.totalDistanceMeters > 0
                      ? `${(summary.totalDistanceMeters / 1000).toFixed(2)} km`
                      : "0.00 km"}
                  </span>
                  <span className={styles.heroMetricSub}>
                    {summary.totalDistanceMeters > 0
                      ? `${(summary.totalDistanceMeters / 1609.344).toFixed(2)} mi`
                      : formatDuration(summary.totalTimerSeconds)}
                  </span>
                </div>
              </div>

              <ToolActionButton
                intent="primary"
                fullWidth
                type="button"
                onClick={handleDownload}
              >
                <Download aria-hidden="true" className="size-4" />
                {t("summary.downloadButton")}
              </ToolActionButton>

              <p className={styles.downloadMeta}>
                {t("summary.downloadMeta", {
                  fileName: summary.outputFileName,
                  size: formatBytes(summary.repairedByteLength),
                })}
              </p>

              <div className={styles.metricGrid}>
                <div className={styles.metricCell}>
                  <span className={styles.metricLabel}>
                    {t("summary.sport")}
                  </span>
                  <span
                    className={`${styles.metricValue} ${styles.sportValue}`}
                  >
                    {summary.sport}
                  </span>
                </div>
                <div className={styles.metricCell}>
                  <span className={styles.metricLabel}>
                    {t("summary.duration")}
                  </span>
                  <span className={styles.metricValue}>
                    {formatDuration(summary.totalTimerSeconds)} /{" "}
                    {formatDuration(summary.totalElapsedSeconds)}
                  </span>
                </div>
                {summary.lapCount > 0 ? (
                  <div className={styles.metricCell}>
                    <span className={styles.metricLabel}>
                      {t("summary.laps")}
                    </span>
                    <span className={styles.metricValue}>
                      {summary.lapCount}
                    </span>
                  </div>
                ) : null}
                {summary.avgHeartRate != null &&
                summary.maxHeartRate != null ? (
                  <div className={styles.metricCell}>
                    <span className={styles.metricLabel}>
                      {t("summary.avgMaxHr")}
                    </span>
                    <span className={styles.metricValue}>
                      {summary.avgHeartRate} / {summary.maxHeartRate} bpm
                    </span>
                  </div>
                ) : null}
                {summary.avgPower != null && summary.maxPower != null ? (
                  <div className={styles.metricCell}>
                    <span className={styles.metricLabel}>
                      {t("summary.avgMaxPower")}
                    </span>
                    <span className={styles.metricValue}>
                      {summary.avgPower} / {summary.maxPower} W
                    </span>
                  </div>
                ) : null}
              </div>

              <div className={styles.noticeStrip}>
                {t("summary.cleanedSummary", {
                  gps: summary.cleanedGpsSpikes,
                  hr: summary.cleanedHrSpikes,
                  power: summary.cleanedPowerSpikes,
                  ts: summary.removedTimestampRecords,
                })}
              </div>
            </div>
          ) : (
            <div className={styles.emptyState}>
              <h2 className={styles.emptyStateTitle}>
                {t("summary.emptyTitle")}
              </h2>
              <p className={styles.emptyStateBody}>{t("summary.emptyBody")}</p>
            </div>
          )}
        </div>
      </aside>
    </section>
  );
}
