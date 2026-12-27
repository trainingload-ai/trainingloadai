"use client";

import {
  useCallback,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { useTranslations } from "next-intl";
import {
  ArrowRight,
  CircleAlert,
  Download,
  FileSpreadsheet,
  FlaskConical,
  Loader2,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { TrackedLink } from "@/components/TrackedLink";
import { withLocalePath } from "@/lib/locale-url";
import {
  MAX_FIT_CSV_FILE_BYTES,
  PREVIEW_ROW_LIMIT,
  buildDatasetTable,
  buildSampleFitFileBuffer,
  columnsForDataset,
  parseFitBufferToCsvData,
  populatedColumnKeys,
  populatedColumnKeysForFiles,
  serializeCombinedFilesToCsv,
  serializeDatasetToCsv,
  type FitCsvDatasetId,
  type FitCsvDistanceUnit,
  type FitCsvExportOptions,
  type FitCsvSpeedUnit,
  type ParsedFitCsvFile,
} from "@/lib/fit-to-csv";
import { elapsedMilliseconds, trackToolEvent } from "@/lib/tool-analytics";
import styles from "./fit-to-csv.module.css";

const TOOL_ID = "activity_file_converter_fit-to-csv" as const;

const DATASET_IDS: readonly FitCsvDatasetId[] = ["records", "laps", "session"];
const SPEED_UNIT_IDS: readonly FitCsvSpeedUnit[] = [
  "mps",
  "kmh",
  "min_km",
  "min_mi",
];
const DISTANCE_UNIT_IDS: readonly FitCsvDistanceUnit[] = [
  "metric",
  "imperial",
];

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function triggerCsvDownload(content: string, fileName: string) {
  const blob = new Blob([content], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function FitToCsvClient({ lang = "en" }: { lang?: string } = {}) {
  const t = useTranslations("fitToCsv");
  const columnLabels =
    lang === "ja"
      ? (t.raw("client.columnLabels") as Record<string, string>)
      : null;
  const formatColumnLabel = useCallback(
    (key: string, csvHeader: string) => {
      const localized = columnLabels?.[key];
      return localized ? `${localized} (${csvHeader})` : csvHeader;
    },
    [columnLabels],
  );
  const viewerHref = withLocalePath(lang, "/fit-file-viewer");
  const reviewHref = withLocalePath(lang, "/free-ai-workout-review");
  const idPrefix = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const tabRefs = useRef<Record<FitCsvDatasetId, HTMLButtonElement | null>>({
    records: null,
    laps: null,
    session: null,
  });

  const [files, setFiles] = useState<ParsedFitCsvFile[]>([]);
  const [activeFileId, setActiveFileId] = useState<string | null>(null);
  const [dataset, setDataset] = useState<FitCsvDatasetId>("records");
  const [speedUnit, setSpeedUnit] = useState<FitCsvSpeedUnit>("min_km");
  const [distanceUnit, setDistanceUnit] =
    useState<FitCsvDistanceUnit>("metric");
  const [selectedColumnsByDataset, setSelectedColumnsByDataset] = useState<
    Partial<Record<FitCsvDatasetId, string[]>>
  >({});
  const [isDragging, setIsDragging] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const formatErrorMessage = useCallback(
    (fileName: string, err: unknown) => {
      const code = err instanceof Error ? err.message : String(err);
      if (code === "EMPTY_FILE") {
        return t("client.errors.emptyFile", { fileName });
      }
      if (code === "FILE_TOO_LARGE") {
        return t("client.errors.fileTooLarge", {
          fileName,
          maxMb: Math.round(MAX_FIT_CSV_FILE_BYTES / 1024 / 1024),
        });
      }
      if (code === "INVALID_FIT") {
        return t("client.errors.invalidFit", { fileName });
      }
      return t("client.errors.decodeFailed", { fileName });
    },
    [t],
  );

  const activeFile = useMemo(
    () => files.find((item) => item.id === activeFileId) ?? files[0] ?? null,
    [activeFileId, files],
  );

  const allColumns = useMemo(() => columnsForDataset(dataset), [dataset]);

  const activeSelectedColumns = useMemo(() => {
    const explicit = selectedColumnsByDataset[dataset];
    if (explicit) return explicit;
    if (files.length > 0) return populatedColumnKeysForFiles(files, dataset);
    return allColumns.map((col) => col.key);
  }, [allColumns, dataset, files, selectedColumnsByDataset]);

  const exportOptions = useMemo<FitCsvExportOptions>(
    () => ({
      speedUnit,
      distanceUnit,
      selectedColumns: activeSelectedColumns,
      includeBom: true,
    }),
    [activeSelectedColumns, distanceUnit, speedUnit],
  );

  const previewTable = useMemo(() => {
    if (!activeFile) return null;
    return buildDatasetTable(
      activeFile,
      dataset,
      exportOptions,
      PREVIEW_ROW_LIMIT,
    );
  }, [activeFile, dataset, exportOptions]);

  const processFiles = useCallback(
    async (rawFiles: File[]) => {
      if (rawFiles.length === 0) return;
      const startedAt = performance.now();
      setIsParsing(true);
      setError(null);
      setStatusMessage(null);
      trackToolEvent("tool_started", TOOL_ID, {
        input_origin: "user",
        source_format: "fit",
        output_format: "csv",
      });

      const parsedBatch: ParsedFitCsvFile[] = [];
      const errors: string[] = [];

      for (const file of rawFiles) {
        try {
          if (file.size > MAX_FIT_CSV_FILE_BYTES) {
            throw new Error("FILE_TOO_LARGE");
          }
          const buffer = await file.arrayBuffer();
          const parsed = await parseFitBufferToCsvData(file.name, buffer);
          parsedBatch.push(parsed);
        } catch (err) {
          errors.push(formatErrorMessage(file.name, err));
        }
      }

      if (parsedBatch.length > 0) {
        const nonSample = files.filter((item) => !item.isSample);
        const nextFiles = [...nonSample, ...parsedBatch];
        setFiles(nextFiles);
        const firstNew = parsedBatch[0];
        setActiveFileId(firstNew.id);
        setSelectedColumnsByDataset({
          records: populatedColumnKeysForFiles(nextFiles, "records"),
          laps: populatedColumnKeysForFiles(nextFiles, "laps"),
          session: populatedColumnKeysForFiles(nextFiles, "session"),
        });
        setStatusMessage(
          parsedBatch.length === 1
            ? t("client.status.decodedSingle", {
                fileName: firstNew.fileName,
                records: firstNew.records.length.toLocaleString(),
                laps: firstNew.laps.length,
              })
            : t("client.status.decodedBatch", {
                count: parsedBatch.length,
              }),
        );
        trackToolEvent("tool_completed", TOOL_ID, {
          input_origin: "user",
          source_format: "fit",
          output_format: "csv",
          duration_ms: elapsedMilliseconds(startedAt),
        });
      }

      if (errors.length > 0) {
        setError(errors.join(" "));
        trackToolEvent("tool_failed", TOOL_ID, {
          error_code: "parse_failed",
          source_format: "fit",
        });
      }
      setIsParsing(false);
    },
    [files, formatErrorMessage, t],
  );

  const handleTrySample = useCallback(async () => {
    const startedAt = performance.now();
    setIsParsing(true);
    setError(null);
    setStatusMessage(null);
    trackToolEvent("tool_started", TOOL_ID, {
      input_origin: "example",
      source_format: "fit",
      output_format: "csv",
    });

    try {
      const buffer = await buildSampleFitFileBuffer();
      const parsed = await parseFitBufferToCsvData(
        "sample-garmin-10k-tempo.fit",
        buffer,
        { isSample: true, id: "sample-garmin-10k-tempo" },
      );
      setFiles([parsed]);
      setActiveFileId(parsed.id);
      setDataset("records");
      setSelectedColumnsByDataset({
        records: populatedColumnKeys(parsed, "records"),
        laps: populatedColumnKeys(parsed, "laps"),
        session: populatedColumnKeys(parsed, "session"),
      });
      setStatusMessage(
        t("client.status.loadedSample", {
          records: parsed.records.length,
          laps: parsed.laps.length,
        }),
      );
      trackToolEvent("tool_completed", TOOL_ID, {
        input_origin: "example",
        source_format: "fit",
        output_format: "csv",
        duration_ms: elapsedMilliseconds(startedAt),
      });
    } catch (err) {
      setError(formatErrorMessage("sample-garmin-10k-tempo.fit", err));
    } finally {
      setIsParsing(false);
    }
  }, [formatErrorMessage, t]);

  const handleRemoveFile = useCallback(
    (id: string) => {
      setFiles((prev) => {
        const next = prev.filter((item) => item.id !== id);
        if (activeFileId === id) {
          setActiveFileId(next[0]?.id ?? null);
        }
        return next;
      });
      setError(null);
    },
    [activeFileId],
  );

  const handleClearAll = useCallback(() => {
    setFiles([]);
    setActiveFileId(null);
    setSelectedColumnsByDataset({});
    setError(null);
    setStatusMessage(null);
  }, []);

  const handleToggleColumn = useCallback(
    (columnKey: string) => {
      setSelectedColumnsByDataset((prev) => {
        const current = prev[dataset] ?? activeSelectedColumns;
        const exists = current.includes(columnKey);
        const next = exists
          ? current.filter((key) => key !== columnKey)
          : [...current, columnKey];
        return { ...prev, [dataset]: next };
      });
    },
    [activeSelectedColumns, dataset],
  );

  const handleSelectAllColumns = useCallback(() => {
    setSelectedColumnsByDataset((prev) => ({
      ...prev,
      [dataset]: allColumns.map((col) => col.key),
    }));
  }, [allColumns, dataset]);

  const handleSelectPopulatedColumns = useCallback(() => {
    if (files.length === 0) return;
    setSelectedColumnsByDataset((prev) => ({
      ...prev,
      [dataset]: populatedColumnKeysForFiles(files, dataset),
    }));
  }, [dataset, files]);

  const handleTabKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
      let nextIndex: number | null = null;
      if (event.key === "ArrowRight") {
        nextIndex = (currentIndex + 1) % DATASET_IDS.length;
      } else if (event.key === "ArrowLeft") {
        nextIndex = (currentIndex - 1 + DATASET_IDS.length) % DATASET_IDS.length;
      } else if (event.key === "Home") {
        nextIndex = 0;
      } else if (event.key === "End") {
        nextIndex = DATASET_IDS.length - 1;
      }
      if (nextIndex !== null) {
        event.preventDefault();
        const nextDataset = DATASET_IDS[nextIndex];
        setDataset(nextDataset);
        tabRefs.current[nextDataset]?.focus();
      }
    },
    [],
  );

  const datasetCounts: Record<FitCsvDatasetId, number> = activeFile
    ? {
        records: activeFile.records.length,
        laps: activeFile.laps.length,
        session: activeFile.sessions.length,
      }
    : { records: 0, laps: 0, session: 0 };

  const combinedDatasetCounts = useMemo<Record<FitCsvDatasetId, number>>(
    () => ({
      records: files.reduce((sum, item) => sum + item.records.length, 0),
      laps: files.reduce((sum, item) => sum + item.laps.length, 0),
      session: files.reduce((sum, item) => sum + item.sessions.length, 0),
    }),
    [files],
  );

  const handleDownloadCurrent = useCallback(() => {
    if (!activeFile || activeSelectedColumns.length === 0) return;
    const { fileName, content, rowCount } = serializeDatasetToCsv(
      activeFile,
      dataset,
      exportOptions,
    );
    triggerCsvDownload(content, fileName);
    setStatusMessage(
      t("client.status.downloadedSingle", {
        fileName,
        rows: rowCount.toLocaleString(),
      }),
    );
    trackToolEvent("tool_exported", TOOL_ID, {
      export_format: `csv_${dataset}`,
      input_origin: activeFile.isSample ? "example" : "user",
    });
  }, [activeFile, activeSelectedColumns.length, dataset, exportOptions, t]);

  const handleDownloadCombined = useCallback(() => {
    if (
      files.length < 2 ||
      activeSelectedColumns.length === 0 ||
      combinedDatasetCounts[dataset] === 0
    ) {
      return;
    }
    const { fileName, content, rowCount } = serializeCombinedFilesToCsv(
      files,
      dataset,
      exportOptions,
    );
    triggerCsvDownload(content, fileName);
    setStatusMessage(
      t("client.status.downloadedCombined", {
        fileName,
        rows: rowCount.toLocaleString(),
        count: files.length,
      }),
    );
    trackToolEvent("tool_exported", TOOL_ID, {
      export_format: `csv_combined_${dataset}`,
      input_origin: "user",
    });
  }, [
    activeSelectedColumns.length,
    combinedDatasetCounts,
    dataset,
    exportOptions,
    files,
    t,
  ]);

  const activeDatasetLabel = t(`client.datasets.${dataset}`);
  const tableCaptionId = `${idPrefix}-preview-caption`;
  const activeTabId = `${idPrefix}-tab-${dataset}`;

  return (
    <section
      aria-label={t("client.sectionAria")}
      className={styles.workbench}
    >
      <div className={styles.uploadShell}>
        <input
          ref={fileInputRef}
          type="file"
          accept=".fit,application/octet-stream"
          multiple
          className="hidden"
          aria-label={t("client.fileInputAria")}
          onChange={(event) => {
            const list = event.target.files ? Array.from(event.target.files) : [];
            event.target.value = "";
            void processFiles(list);
          }}
        />

        <button
          type="button"
          className={styles.dropzone}
          data-dragging={isDragging ? "true" : "false"}
          aria-busy={isParsing}
          onClick={() => fileInputRef.current?.click()}
          onDragEnter={() => setIsDragging(true)}
          onDragOver={(event) => {
            event.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setIsDragging(false);
            const dropped = Array.from(event.dataTransfer.files || []);
            void processFiles(dropped);
          }}
        >
          <span className={styles.dropzoneIcon} aria-hidden="true">
            {isParsing ? (
              <Loader2 className="size-5 animate-spin" />
            ) : (
              <Upload className="size-5" />
            )}
          </span>
          <span className={styles.dropzoneTitle}>
            {isParsing
              ? t("client.dropzone.decoding")
              : t("client.dropzone.prompt")}
          </span>
          <span className={styles.dropzoneHint}>{t("client.dropzone.hint")}</span>
        </button>

        <div className={styles.uploadActions}>
          <div className={styles.uploadActionGroup}>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnPrimary}`}
              onClick={() => fileInputRef.current?.click()}
              disabled={isParsing}
            >
              <FileSpreadsheet aria-hidden="true" className="size-4" />
              {t("client.actions.chooseFiles")}
            </button>
            <button
              type="button"
              className={styles.btn}
              onClick={() => void handleTrySample()}
              disabled={isParsing}
            >
              <FlaskConical aria-hidden="true" className="size-4" />
              {t("client.actions.trySample")}
            </button>
            {files.length > 0 ? (
              <button
                type="button"
                className={styles.btn}
                onClick={handleClearAll}
                disabled={isParsing}
              >
                <Trash2 aria-hidden="true" className="size-4" />
                {t("client.actions.clear")}
              </button>
            ) : null}
          </div>

          <p className={styles.statusText} role="status" aria-live="polite">
            {statusMessage ?? t("page.privacyBadge")}
          </p>
        </div>

        {error ? (
          <div className={styles.alertBox} role="alert" aria-live="assertive">
            <CircleAlert
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0"
            />
            <span>{error}</span>
          </div>
        ) : null}

        {files.length > 0 ? (
          <div className={styles.fileBar} aria-label={t("client.files.aria")}>
            {files.map((item) => {
              const isSelected = activeFile?.id === item.id;
              return (
                <div
                  key={item.id}
                  className={styles.fileChip}
                  data-active={isSelected ? "true" : "false"}
                >
                  <button
                    type="button"
                    className={styles.fileChipSelect}
                    aria-pressed={isSelected}
                    onClick={() => setActiveFileId(item.id)}
                  >
                    {t("client.files.chipLabel", {
                      fileName: item.fileName,
                      rows: item.records.length.toLocaleString(),
                    })}
                  </button>
                  <button
                    type="button"
                    className={styles.fileChipRemove}
                    aria-label={t("client.files.removeAria", {
                      fileName: item.fileName,
                    })}
                    onClick={() => handleRemoveFile(item.id)}
                  >
                    <X aria-hidden="true" className="size-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>

      {activeFile ? (
        <>
          <div className={styles.summaryGrid} aria-label={t("client.summary.aria")}>
            <div className={styles.statCard}>
              <span className={styles.statLabel}>
                {t("client.summary.sport")}
              </span>
              <span className={styles.statValue}>
                {activeFile.sport ?? t("client.summary.sportUnknown")}
              </span>
            </div>
            <div className={styles.statCard}>
              <span className={styles.statLabel}>
                {t("client.summary.records")}
              </span>
              <span className={styles.statValue}>
                {activeFile.records.length.toLocaleString()}
              </span>
            </div>
            <div className={styles.statCard}>
              <span className={styles.statLabel}>
                {t("client.summary.laps")}
              </span>
              <span className={styles.statValue}>
                {activeFile.laps.length.toLocaleString()}
              </span>
            </div>
            <div className={styles.statCard}>
              <span className={styles.statLabel}>
                {t("client.summary.fileSize")}
              </span>
              <span className={styles.statValue}>
                {formatFileSize(activeFile.fileSize)}
              </span>
            </div>
            <div className={styles.statCard}>
              <span className={styles.statLabel}>
                {t("client.summary.crc")}
              </span>
              <span className={styles.statValue}>
                {activeFile.integrityPassed
                  ? t("client.summary.crcValid")
                  : t("client.summary.crcWarning")}
              </span>
            </div>
          </div>

          <div className={styles.exportPanel}>
            <div className={styles.panelTopBar}>
              <div
                role="tablist"
                aria-label={t("client.datasets.tablistAria")}
                className={styles.tablist}
              >
                {DATASET_IDS.map((datasetId, index) => {
                  const selected = dataset === datasetId;
                  return (
                    <button
                      key={datasetId}
                      ref={(node) => {
                        tabRefs.current[datasetId] = node;
                      }}
                      id={`${idPrefix}-tab-${datasetId}`}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      tabIndex={selected ? 0 : -1}
                      className={styles.tabButton}
                      onClick={() => setDataset(datasetId)}
                      onKeyDown={(event) => handleTabKeyDown(event, index)}
                    >
                      <span>
                        {t("client.datasets.tabLabel", {
                          dataset: t(`client.datasets.${datasetId}`),
                        })}
                      </span>
                      <span className={styles.tabCount}>
                        {datasetCounts[datasetId].toLocaleString()}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className={styles.uploadActionGroup}>
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnPrimary}`}
                  onClick={handleDownloadCurrent}
                  disabled={
                    activeSelectedColumns.length === 0 ||
                    datasetCounts[dataset] === 0
                  }
                >
                  <Download aria-hidden="true" className="size-4" />
                  {t("client.actions.downloadCurrent", {
                    dataset: activeDatasetLabel,
                  })}
                </button>
                {files.length > 1 ? (
                  <button
                    type="button"
                    className={styles.btn}
                    onClick={handleDownloadCombined}
                    disabled={
                      activeSelectedColumns.length === 0 ||
                      combinedDatasetCounts[dataset] === 0
                    }
                  >
                    <Download aria-hidden="true" className="size-4" />
                    {t("client.actions.downloadCombined", {
                      count: files.length,
                    })}
                  </button>
                ) : null}
              </div>
            </div>

            <div className={styles.controlsRow}>
              <div className={styles.controlGroup}>
                <span className={styles.controlLabel}>
                  {t("client.units.speedLabel")}
                </span>
                <div
                  className={styles.segmented}
                  role="group"
                  aria-label={t("client.units.speedAria")}
                >
                  {SPEED_UNIT_IDS.map((unitId) => (
                    <button
                      key={unitId}
                      type="button"
                      className={styles.segmentBtn}
                      aria-pressed={speedUnit === unitId}
                      onClick={() => setSpeedUnit(unitId)}
                    >
                      {t(`client.units.${unitId}`)}
                    </button>
                  ))}
                </div>
              </div>

              <div className={styles.controlGroup}>
                <span className={styles.controlLabel}>
                  {t("client.units.distanceLabel")}
                </span>
                <div
                  className={styles.segmented}
                  role="group"
                  aria-label={t("client.units.distanceAria")}
                >
                  {DISTANCE_UNIT_IDS.map((unitId) => (
                    <button
                      key={unitId}
                      type="button"
                      className={styles.segmentBtn}
                      aria-pressed={distanceUnit === unitId}
                      onClick={() => setDistanceUnit(unitId)}
                    >
                      {t(`client.units.${unitId}`)}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className={styles.columnPicker}>
              <div className={styles.columnPickerHead}>
                <span className={styles.controlLabel}>
                  {t("client.columns.heading", {
                    selected: activeSelectedColumns.length,
                    total: allColumns.length,
                  })}
                </span>
                <div className={styles.uploadActionGroup}>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnSm}`}
                    onClick={handleSelectPopulatedColumns}
                  >
                    {t("client.actions.populatedOnly")}
                  </button>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnSm}`}
                    onClick={handleSelectAllColumns}
                  >
                    {t("client.actions.selectAll")}
                  </button>
                </div>
              </div>

              <div className={styles.columnGrid}>
                {allColumns.map((col) => {
                  const checked = activeSelectedColumns.includes(col.key);
                  return (
                    <label key={col.key} className={styles.checkboxLabel}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => handleToggleColumn(col.key)}
                      />
                      <span>
                        {formatColumnLabel(
                          col.key,
                          col.csvHeader(exportOptions),
                        )}{" "}
                        <span className={styles.checkboxUnit}>
                          ({col.unitLabel(exportOptions)})
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>

              {activeSelectedColumns.length === 0 ? (
                <p className={styles.alertBox} role="alert">
                  {t("client.columns.noneSelected")}
                </p>
              ) : null}
            </div>

            <div role="tabpanel" aria-labelledby={activeTabId}>
              {previewTable &&
              previewTable.columns.length > 0 &&
              previewTable.rows.length > 0 ? (
                <div
                  tabIndex={0}
                  role="region"
                  aria-labelledby={tableCaptionId}
                  className={styles.tableWrap}
                >
                  <table className={styles.dataTable}>
                    <caption id={tableCaptionId} className={styles.tableCaption}>
                      {t("client.table.caption", {
                        shown: previewTable.rows.length,
                        total: previewTable.totalRows.toLocaleString(),
                        dataset: activeDatasetLabel.toLowerCase(),
                        fileName: activeFile.fileName,
                      })}
                    </caption>
                    <thead>
                      <tr>
                        {previewTable.columns.map((col) => (
                          <th key={col.key} scope="col">
                            {formatColumnLabel(col.key, col.header)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {previewTable.rows.map((row, rowIndex) => (
                        <tr key={rowIndex}>
                          {row.map((cell, colIndex) =>
                            colIndex === 0 ? (
                              <th key={colIndex} scope="row">
                                {cell === null ? "—" : String(cell)}
                              </th>
                            ) : (
                              <td key={colIndex}>
                                {cell === null ? "—" : String(cell)}
                              </td>
                            ),
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className={styles.emptyTable}>
                  {t("client.table.empty", {
                    dataset: activeDatasetLabel.toLowerCase(),
                    fileName: activeFile.fileName,
                  })}
                </div>
              )}
            </div>
          </div>

          <div className={styles.postParseCta}>
            <div className={styles.postParseCopy}>
              <p className={styles.postParseTitle}>
                {t("client.postParseCta.title")}
              </p>
              <p className={styles.postParseDesc}>
                {t("client.postParseCta.description")}
              </p>
            </div>
            <div className={styles.uploadActionGroup}>
              <TrackedLink
                href={viewerHref}
                className={`${styles.btn} ${styles.btnPrimary}`}
                eventName="related_tool_clicked"
                eventProperties={{
                  href: viewerHref,
                  label: t("client.postParseCta.viewerLabel"),
                  location: "fit_to_csv_post_parse",
                }}
              >
                {t("client.postParseCta.viewerLabel")}
                <ArrowRight aria-hidden="true" className="size-4" />
              </TrackedLink>
              <TrackedLink
                href={reviewHref}
                className={styles.btn}
                eventName="related_tool_clicked"
                eventProperties={{
                  href: reviewHref,
                  label: t("client.postParseCta.reviewLabel"),
                  location: "fit_to_csv_post_parse",
                }}
              >
                {t("client.postParseCta.reviewLabel")}
                <ArrowRight aria-hidden="true" className="size-4" />
              </TrackedLink>
            </div>
          </div>
        </>
      ) : (
        <div className={styles.privacyBar}>
          <ShieldCheck
            aria-hidden="true"
            className={`size-4 ${styles.privacyIcon}`}
          />
          <span>
            {t("client.emptyHint.before")}
            <strong>{t("client.emptyHint.strong")}</strong>
            {t("client.emptyHint.after")}
          </span>
        </div>
      )}
    </section>
  );
}
