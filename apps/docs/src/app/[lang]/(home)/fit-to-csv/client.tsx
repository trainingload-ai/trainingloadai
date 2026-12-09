"use client";

import {
  useCallback,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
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
import {
  MAX_FIT_CSV_FILE_BYTES,
  PREVIEW_ROW_LIMIT,
  buildDatasetTable,
  buildSampleFitFileBuffer,
  columnsForDataset,
  parseFitBufferToCsvData,
  populatedColumnKeys,
  serializeCombinedFilesToCsv,
  serializeDatasetToCsv,
  type FitCsvDatasetId,
  type FitCsvDistanceUnit,
  type FitCsvExportOptions,
  type FitCsvSpeedUnit,
  type ParsedFitCsvFile,
} from "@/lib/fit-to-csv";
import { FIT_TO_CSV_SEO } from "@/lib/fit-to-csv-content";
import { elapsedMilliseconds, trackToolEvent } from "@/lib/tool-analytics";
import styles from "./fit-to-csv.module.css";

const TOOL_ID = "activity_file_converter_fit-to-csv" as const;

const DATASETS: ReadonlyArray<{ id: FitCsvDatasetId; label: string }> = [
  { id: "records", label: "Records" },
  { id: "laps", label: "Laps" },
  { id: "session", label: "Session" },
];

const SPEED_UNITS: ReadonlyArray<{ id: FitCsvSpeedUnit; label: string }> = [
  { id: "mps", label: "m/s" },
  { id: "kmh", label: "km/h" },
  { id: "min_km", label: "min/km" },
  { id: "min_mi", label: "min/mi" },
];

const DISTANCE_UNITS: ReadonlyArray<{ id: FitCsvDistanceUnit; label: string }> =
  [
    { id: "metric", label: "Metric (m / km)" },
    { id: "imperial", label: "Imperial (mi / ft)" },
  ];

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatErrorMessage(fileName: string, err: unknown) {
  const code = err instanceof Error ? err.message : String(err);
  if (code === "EMPTY_FILE") {
    return `${fileName}: File is empty. Choose a valid Garmin, Wahoo, or Zwift .fit activity file.`;
  }
  if (code === "FILE_TOO_LARGE") {
    return `${fileName}: File exceeds the ${Math.round(MAX_FIT_CSV_FILE_BYTES / 1024 / 1024)} MB browser limit.`;
  }
  if (code === "INVALID_FIT") {
    return `${fileName}: Not a valid .FIT binary file. Check that you selected an uncompressed .fit file (not .zip, .gpx, or .tcx).`;
  }
  return `${fileName}: Could not decode this .FIT file. The file may be truncated or corrupted.`;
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

export function FitToCsvClient() {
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

  const activeFile = useMemo(
    () => files.find((item) => item.id === activeFileId) ?? files[0] ?? null,
    [activeFileId, files],
  );

  const allColumns = useMemo(() => columnsForDataset(dataset), [dataset]);

  const activeSelectedColumns = useMemo(() => {
    const explicit = selectedColumnsByDataset[dataset];
    if (explicit) return explicit;
    if (activeFile) return populatedColumnKeys(activeFile, dataset);
    return allColumns.map((col) => col.key);
  }, [activeFile, allColumns, dataset, selectedColumnsByDataset]);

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

  const processFiles = useCallback(async (rawFiles: File[]) => {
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
      setFiles((prev) => {
        const nonSample = prev.filter((item) => !item.isSample);
        return [...nonSample, ...parsedBatch];
      });
      const firstNew = parsedBatch[0];
      setActiveFileId(firstNew.id);
      setSelectedColumnsByDataset({
        records: populatedColumnKeys(firstNew, "records"),
        laps: populatedColumnKeys(firstNew, "laps"),
        session: populatedColumnKeys(firstNew, "session"),
      });
      setStatusMessage(
        parsedBatch.length === 1
          ? `Decoded ${firstNew.fileName} locally (${firstNew.records.length.toLocaleString()} records, ${firstNew.laps.length} laps).`
          : `Decoded ${parsedBatch.length} FIT files locally. Ready to preview and export.`,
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
  }, []);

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
        `Loaded sample Garmin activity (${parsed.records.length} records, ${parsed.laps.length} laps, 1 session).`,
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
  }, []);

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
    if (!activeFile) return;
    setSelectedColumnsByDataset((prev) => ({
      ...prev,
      [dataset]: populatedColumnKeys(activeFile, dataset),
    }));
  }, [activeFile, dataset]);

  const handleTabKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
      let nextIndex: number | null = null;
      if (event.key === "ArrowRight") {
        nextIndex = (currentIndex + 1) % DATASETS.length;
      } else if (event.key === "ArrowLeft") {
        nextIndex = (currentIndex - 1 + DATASETS.length) % DATASETS.length;
      } else if (event.key === "Home") {
        nextIndex = 0;
      } else if (event.key === "End") {
        nextIndex = DATASETS.length - 1;
      }
      if (nextIndex !== null) {
        event.preventDefault();
        const nextDataset = DATASETS[nextIndex].id;
        setDataset(nextDataset);
        tabRefs.current[nextDataset]?.focus();
      }
    },
    [],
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
      `Downloaded ${fileName} (${rowCount.toLocaleString()} rows, UTF-8 BOM for Excel).`,
    );
    trackToolEvent("tool_exported", TOOL_ID, {
      export_format: `csv_${dataset}`,
      input_origin: activeFile.isSample ? "example" : "user",
    });
  }, [activeFile, activeSelectedColumns.length, dataset, exportOptions]);

  const handleDownloadCombined = useCallback(() => {
    if (files.length < 2 || activeSelectedColumns.length === 0) return;
    const { fileName, content, rowCount } = serializeCombinedFilesToCsv(
      files,
      dataset,
      exportOptions,
    );
    triggerCsvDownload(content, fileName);
    setStatusMessage(
      `Downloaded ${fileName} (${rowCount.toLocaleString()} combined rows across ${files.length} files).`,
    );
    trackToolEvent("tool_exported", TOOL_ID, {
      export_format: `csv_combined_${dataset}`,
      input_origin: "user",
    });
  }, [activeSelectedColumns.length, dataset, exportOptions, files]);

  const datasetCounts: Record<FitCsvDatasetId, number> = activeFile
    ? {
        records: activeFile.records.length,
        laps: activeFile.laps.length,
        session: activeFile.sessions.length,
      }
    : { records: 0, laps: 0, session: 0 };

  const activeDatasetLabel =
    DATASETS.find((item) => item.id === dataset)?.label ?? "Records";
  const tableCaptionId = `${idPrefix}-preview-caption`;
  const activeTabId = `${idPrefix}-tab-${dataset}`;

  return (
    <section aria-label="FIT to CSV Converter Tool" className={styles.workbench}>
      <div className={styles.uploadShell}>
        <input
          ref={fileInputRef}
          type="file"
          accept=".fit,application/octet-stream"
          multiple
          className="hidden"
          aria-label="Choose one or more .fit files"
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
              ? "Decoding .FIT file locally..."
              : "Drop Garmin, Wahoo, Coros, or Zwift .FIT files here — or click to browse"}
          </span>
          <span className={styles.dropzoneHint}>
            Select one or multiple .fit files (up to 50 MB each). Instant client-side conversion to Records, Laps, and Session CSV with UTF-8 BOM for Excel.
          </span>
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
              Choose .FIT File(s)
            </button>
            <button
              type="button"
              className={styles.btn}
              onClick={() => void handleTrySample()}
              disabled={isParsing}
            >
              <FlaskConical aria-hidden="true" className="size-4" />
              Try Sample FIT File
            </button>
            {files.length > 0 ? (
              <button
                type="button"
                className={styles.btn}
                onClick={handleClearAll}
                disabled={isParsing}
              >
                <Trash2 aria-hidden="true" className="size-4" />
                Clear
              </button>
            ) : null}
          </div>

          <p className={styles.statusText} role="status" aria-live="polite">
            {statusMessage ?? FIT_TO_CSV_SEO.privacyBadge}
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
          <div className={styles.fileBar} aria-label="Loaded FIT files">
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
                    {item.fileName} ({item.records.length.toLocaleString()} rows)
                  </button>
                  <button
                    type="button"
                    className={styles.fileChipRemove}
                    aria-label={`Remove ${item.fileName}`}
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
          <div className={styles.summaryGrid} aria-label="Decoded FIT summary">
            <div className={styles.statCard}>
              <span className={styles.statLabel}>Sport</span>
              <span className={styles.statValue}>
                {activeFile.sport ?? "Unknown"}
              </span>
            </div>
            <div className={styles.statCard}>
              <span className={styles.statLabel}>Records</span>
              <span className={styles.statValue}>
                {activeFile.records.length.toLocaleString()}
              </span>
            </div>
            <div className={styles.statCard}>
              <span className={styles.statLabel}>Laps</span>
              <span className={styles.statValue}>
                {activeFile.laps.length.toLocaleString()}
              </span>
            </div>
            <div className={styles.statCard}>
              <span className={styles.statLabel}>File Size</span>
              <span className={styles.statValue}>
                {formatFileSize(activeFile.fileSize)}
              </span>
            </div>
            <div className={styles.statCard}>
              <span className={styles.statLabel}>CRC Check</span>
              <span className={styles.statValue}>
                {activeFile.integrityPassed ? "Valid" : "Warning"}
              </span>
            </div>
          </div>

          <div className={styles.exportPanel}>
            <div className={styles.panelTopBar}>
              <div
                role="tablist"
                aria-label="Choose FIT table to preview and export"
                className={styles.tablist}
              >
                {DATASETS.map((item, index) => {
                  const selected = dataset === item.id;
                  return (
                    <button
                      key={item.id}
                      ref={(node) => {
                        tabRefs.current[item.id] = node;
                      }}
                      id={`${idPrefix}-tab-${item.id}`}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      tabIndex={selected ? 0 : -1}
                      className={styles.tabButton}
                      onClick={() => setDataset(item.id)}
                      onKeyDown={(event) => handleTabKeyDown(event, index)}
                    >
                      <span>{item.label} CSV</span>
                      <span className={styles.tabCount}>
                        {datasetCounts[item.id].toLocaleString()}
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
                  Download {activeDatasetLabel} CSV
                </button>
                {files.length > 1 ? (
                  <button
                    type="button"
                    className={styles.btn}
                    onClick={handleDownloadCombined}
                    disabled={activeSelectedColumns.length === 0}
                  >
                    <Download aria-hidden="true" className="size-4" />
                    Download Combined ({files.length} files)
                  </button>
                ) : null}
              </div>
            </div>

            <div className={styles.controlsRow}>
              <div className={styles.controlGroup}>
                <span className={styles.controlLabel}>Speed / Pace Unit</span>
                <div
                  className={styles.segmented}
                  role="group"
                  aria-label="Speed or pace unit"
                >
                  {SPEED_UNITS.map((unit) => (
                    <button
                      key={unit.id}
                      type="button"
                      className={styles.segmentBtn}
                      aria-pressed={speedUnit === unit.id}
                      onClick={() => setSpeedUnit(unit.id)}
                    >
                      {unit.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className={styles.controlGroup}>
                <span className={styles.controlLabel}>
                  Distance &amp; Elevation
                </span>
                <div
                  className={styles.segmented}
                  role="group"
                  aria-label="Distance and elevation unit system"
                >
                  {DISTANCE_UNITS.map((unit) => (
                    <button
                      key={unit.id}
                      type="button"
                      className={styles.segmentBtn}
                      aria-pressed={distanceUnit === unit.id}
                      onClick={() => setDistanceUnit(unit.id)}
                    >
                      {unit.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className={styles.columnPicker}>
              <div className={styles.columnPickerHead}>
                <span className={styles.controlLabel}>
                  Exported Columns ({activeSelectedColumns.length} /{" "}
                  {allColumns.length})
                </span>
                <div className={styles.uploadActionGroup}>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnSm}`}
                    onClick={handleSelectPopulatedColumns}
                  >
                    Populated only
                  </button>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnSm}`}
                    onClick={handleSelectAllColumns}
                  >
                    Select all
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
                        {col.csvHeader(exportOptions)}{" "}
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
                  Select at least one column to preview and export CSV.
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
                      Showing first {previewTable.rows.length} of{" "}
                      {previewTable.totalRows.toLocaleString()}{" "}
                      {activeDatasetLabel.toLowerCase()} rows from{" "}
                      <strong>{activeFile.fileName}</strong> (UTF-8 BOM CSV
                      ready for Excel &amp; Python).
                    </caption>
                    <thead>
                      <tr>
                        {previewTable.columns.map((col) => (
                          <th key={col.key} scope="col">
                            {col.header}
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
                  No {activeDatasetLabel.toLowerCase()} rows found in{" "}
                  {activeFile.fileName} (or no columns selected).
                </div>
              )}
            </div>
          </div>

          <div className={styles.postParseCta}>
            <div className={styles.postParseCopy}>
              <p className={styles.postParseTitle}>
                Want charts &amp; training load instead of raw CSV?
              </p>
              <p className={styles.postParseDesc}>
                Inspect interactive heart-rate, power, elevation, and 3D route
                charts or run an instant AI workout review on your .FIT file.
              </p>
            </div>
            <div className={styles.uploadActionGroup}>
              <TrackedLink
                href="/fit-file-viewer"
                className={`${styles.btn} ${styles.btnPrimary}`}
                eventName="related_tool_clicked"
                eventProperties={{
                  href: "/fit-file-viewer",
                  label: "Open in FIT File Viewer",
                  location: "fit_to_csv_post_parse",
                }}
              >
                Open in FIT File Viewer
                <ArrowRight aria-hidden="true" className="size-4" />
              </TrackedLink>
              <TrackedLink
                href="/free-ai-workout-review"
                className={styles.btn}
                eventName="related_tool_clicked"
                eventProperties={{
                  href: "/free-ai-workout-review",
                  label: "Free AI Workout Review",
                  location: "fit_to_csv_post_parse",
                }}
              >
                Free AI Workout Review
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
            No file handy? Click <strong>Try Sample FIT File</strong> above to
            inspect a 30-row Garmin activity preview and test Excel-ready CSV
            export.
          </span>
        </div>
      )}
    </section>
  );
}
