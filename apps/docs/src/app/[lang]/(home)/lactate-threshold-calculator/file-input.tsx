"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { ToolActionButton } from "@/components/ToolActionButton";
import { ToolFileDropzone } from "@/components/ToolClientControls";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  estimateThresholdWindow,
  scanBestThresholdEffort,
  type ThresholdRecord,
  type ThresholdFileMetric,
  type ThresholdFileEstimate,
} from "@/lib/threshold-records";
import styles from "./lactate-threshold-calculator.module.css";

function formatMinutes(seconds: number) {
  return String(Math.round((seconds / 60) * 10) / 10);
}

export function ThresholdFileInput({
  metric,
  onResult,
  onReset,
}: {
  metric: ThresholdFileMetric;
  onResult: (result: ThresholdFileEstimate) => void;
  onReset: () => void;
}) {
  const t = useTranslations("lactateThresholdCalculator.client.file");
  const [file, setFile] = useState<File | null>(null);
  const [records, setRecords] = useState<ThresholdRecord[]>([]);
  const [start, setStart] = useState("0");
  const [end, setEnd] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const request = useRef(0);
  useEffect(
    () => () => {
      request.current++;
    },
    [],
  );
  const duration = records.at(-1)?.seconds ?? 0;

  async function selectFile(next: File | null) {
    const id = ++request.current;
    setFile(next);
    setRecords([]);
    setError("");
    setStatusMessage("");
    setBusy(Boolean(next));
    if (!next) {
      onReset();
      return;
    }
    try {
      const { readThresholdFile } = await import("@/lib/threshold-file");
      const parsed = await readThresholdFile(next);
      if (id !== request.current) return;
      const totalMinutes = Math.floor(parsed.at(-1)!.seconds) / 60;
      setRecords(parsed);

      // Auto-scan best 20–60 min threshold effort immediately with zero extra clicks
      const autoEstimate = scanBestThresholdEffort(parsed, metric);
      if (autoEstimate) {
        const startMin = formatMinutes(autoEstimate.startSeconds);
        const endMin = formatMinutes(autoEstimate.endSeconds);
        setStart(startMin);
        setEnd(endMin);
        onResult(autoEstimate);
        setStatusMessage(
          t("autoDetected", {
            start: startMin,
            end: endMin,
          }),
        );
      } else {
        setStart(
          metric === "RACE" || metric === "PACE"
            ? "0"
            : String(
                Math.max(
                  0,
                  Math.floor(totalMinutes - (metric === "HEART_RATE" ? 30 : 20)),
                ),
              ),
        );
        setEnd(String(Math.floor(totalMinutes * 100) / 100));
        setError(t(`errors.${metric}`));
      }
    } catch (err) {
      if (id === request.current) {
        const code =
          err instanceof Error &&
          ["size", "format", "timestamps"].includes(err.message)
            ? err.message
            : "format";
        setError(t(`errors.${code}`));
      }
    } finally {
      if (id === request.current) setBusy(false);
    }
  }

  function applyWindow(nextStart: string, nextEnd: string, explicit = false) {
    setError("");
    const startVal = Number(nextStart);
    const endVal = Number(nextEnd);
    const estimate =
      nextStart.trim() &&
      nextEnd.trim() &&
      Number.isFinite(startVal) &&
      Number.isFinite(endVal)
        ? estimateThresholdWindow(records, metric, startVal * 60, endVal * 60)
        : null;
    if (!estimate) {
      if (explicit) {
        setStatusMessage("");
        setError(t(`errors.${metric}`));
      }
      return;
    }
    onResult(estimate);
    setStatusMessage(t("done"));
  }

  return (
    <div className={styles.filePanel}>
      <ToolFileDropzone
        file={file}
        onFileChange={selectFile}
        accept=".fit,.gpx,.tcx"
        pickStrong={t("pick")}
        pickRest={t("drop")}
        supported={t("formats")}
        dropzoneAria={t("pick")}
        removeFileAria={t("remove")}
        trackingTool="lactate_threshold_calculator"
      />
      {busy ? (
        <p role="status" className={styles.fileHint}>
          <Loader2 className="mr-2 inline size-4 animate-spin" aria-hidden />
          {t("reading")}
        </p>
      ) : null}
      {statusMessage ? (
        <p role="status" className={styles.fileSuccess}>
          {statusMessage}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className={styles.alert}>
          {error}
        </p>
      ) : null}
      {records.length > 0 ? (
        <>
          <p className={styles.fileHint}>
            {t("duration", { minutes: (duration / 60).toFixed(1) })}
          </p>
          <div className={styles.effortGrid}>
            <div className={styles.field}>
              <Label htmlFor="lt-file-start">{t("start")}</Label>
              <Input
                id="lt-file-start"
                inputMode="decimal"
                value={start}
                onChange={(event) => {
                  const nextVal = event.target.value;
                  setStart(nextVal);
                  applyWindow(nextVal, end, false);
                }}
              />
            </div>
            <div className={styles.field}>
              <Label htmlFor="lt-file-end">{t("end")}</Label>
              <Input
                id="lt-file-end"
                inputMode="decimal"
                value={end}
                onChange={(event) => {
                  const nextVal = event.target.value;
                  setEnd(nextVal);
                  applyWindow(start, nextVal, false);
                }}
              />
            </div>
          </div>
          <p className={styles.fileHint}>{t(`method.${metric}`)}</p>
          <ToolActionButton
            intent="secondary"
            type="button"
            onClick={() => applyWindow(start, end, true)}
          >
            {t("calculate")}
          </ToolActionButton>
        </>
      ) : null}
      <p className={styles.fileHint}>{t("privacy")}</p>
    </div>
  );
}
