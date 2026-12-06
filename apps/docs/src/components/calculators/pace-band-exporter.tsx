"use client";

import { Download, Scissors } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatClock, type DisplaySplitRow } from "@/lib/running-pace";
import { trackToolEvent } from "@/lib/tool-analytics";
import styles from "./pace-band-exporter.module.css";

export type PaceBandLabels = {
  downloadPng: string;
  printBand: string;
  bandTitle: string;
  checkpoint: string;
  split: string;
  elapsed: string;
  finish: string;
  cutLine: string;
};

export function renderPaceBandCanvas({
  raceLabel,
  finishTime,
  avgPaceLabel,
  strategyLabel,
  rows,
  labels,
}: {
  raceLabel: string;
  finishTime: string;
  avgPaceLabel: string;
  strategyLabel: string;
  rows: DisplaySplitRow[];
  labels: PaceBandLabels;
}): HTMLCanvasElement {
  const scale = 2;
  const twoColumns = rows.length > 22;
  const colWidth = 310;
  const paddingX = 28;
  const headerHeight = 126;
  const tableHeaderHeight = 32;
  const rowHeight = 28;
  const footerHeight = 46;
  const rowsPerCol = twoColumns ? Math.ceil(rows.length / 2) : rows.length;
  const logicalWidth = twoColumns
    ? paddingX * 2 + colWidth * 2 + 24
    : paddingX * 2 + colWidth;
  const logicalHeight =
    headerHeight + tableHeaderHeight + rowsPerCol * rowHeight + footerHeight;

  const canvas = document.createElement("canvas");
  canvas.width = logicalWidth * scale;
  canvas.height = logicalHeight * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  ctx.scale(scale, scale);

  // Pure white print-friendly background.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, logicalWidth, logicalHeight);

  // Outer cut-line frame.
  ctx.save();
  ctx.strokeStyle = "#a1a1aa";
  ctx.lineWidth = 1;
  ctx.setLineDash([5, 4]);
  ctx.strokeRect(10, 10, logicalWidth - 20, logicalHeight - 20);
  ctx.restore();

  // Neutral dark header band.
  ctx.fillStyle = "#18181b";
  ctx.fillRect(paddingX, 24, logicalWidth - paddingX * 2, 84);

  ctx.fillStyle = "#a1a1aa";
  ctx.font = "600 10px ui-sans-serif, system-ui, -apple-system, sans-serif";
  ctx.fillText(labels.bandTitle.toUpperCase(), paddingX + 14, 44);

  ctx.fillStyle = "#ffffff";
  ctx.font = "700 20px ui-sans-serif, system-ui, -apple-system, sans-serif";
  ctx.fillText(`${raceLabel} · ${finishTime}`, paddingX + 14, 70);

  ctx.fillStyle = "#d4d4d8";
  ctx.font = "500 12px ui-sans-serif, system-ui, -apple-system, sans-serif";
  ctx.fillText(`${avgPaceLabel} · ${strategyLabel}`, paddingX + 14, 92);

  const drawColumn = (colRows: DisplaySplitRow[], startX: number) => {
    const headY = headerHeight;
    ctx.fillStyle = "#f4f4f5";
    ctx.fillRect(startX, headY, colWidth, tableHeaderHeight);

    ctx.fillStyle = "#3f3f46";
    ctx.font = "700 11px ui-sans-serif, system-ui, -apple-system, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(labels.checkpoint, startX + 10, headY + 20);
    ctx.textAlign = "right";
    ctx.fillText(labels.split, startX + colWidth - 96, headY + 20);
    ctx.fillText(labels.elapsed, startX + colWidth - 10, headY + 20);

    colRows.forEach((row, index) => {
      const y = headY + tableHeaderHeight + index * rowHeight;
      if (row.isFinish) {
        ctx.fillStyle = "#e4e4e7";
        ctx.fillRect(startX, y, colWidth, rowHeight);
      } else if (index % 2 === 1) {
        ctx.fillStyle = "#fafafa";
        ctx.fillRect(startX, y, colWidth, rowHeight);
      }

      ctx.strokeStyle = "#e4e4e7";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(startX, y + rowHeight);
      ctx.lineTo(startX + colWidth, y + rowHeight);
      ctx.stroke();

      ctx.fillStyle = "#09090b";
      ctx.font = row.isFinish
        ? "700 12px ui-monospace, SFMono-Regular, Menlo, monospace"
        : "600 12px ui-sans-serif, system-ui, -apple-system, sans-serif";
      ctx.textAlign = "left";
      const label = row.isFinish ? `${labels.finish} (${row.label})` : row.label;
      ctx.fillText(label, startX + 10, y + 18);

      ctx.font = row.isFinish
        ? "700 12px ui-monospace, SFMono-Regular, Menlo, monospace"
        : "500 12px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textAlign = "right";
      ctx.fillText(
        formatClock(row.displaySplitSec),
        startX + colWidth - 96,
        y + 18,
      );
      ctx.font = "700 12px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillText(
        formatClock(row.displayElapsedSec),
        startX + colWidth - 10,
        y + 18,
      );
    });
  };

  if (twoColumns) {
    drawColumn(rows.slice(0, rowsPerCol), paddingX);
    drawColumn(rows.slice(rowsPerCol), paddingX + colWidth + 24);
  } else {
    drawColumn(rows, paddingX);
  }

  // Watermark & cut-line footer.
  ctx.textAlign = "left";
  ctx.fillStyle = "#71717a";
  ctx.font = "500 10px ui-sans-serif, system-ui, -apple-system, sans-serif";
  ctx.fillText(labels.cutLine, paddingX, logicalHeight - 20);

  ctx.textAlign = "right";
  ctx.fillStyle = "#09090b";
  ctx.font = "700 11px ui-sans-serif, system-ui, -apple-system, sans-serif";
  ctx.fillText("trainingload.ai", logicalWidth - paddingX, logicalHeight - 20);

  return canvas;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Print a real physical-size wrist pace band (220mm long x 48mm wide, including
 * a 26mm tape overlap tab at the bottom) inside an isolated hidden iframe so
 * it always prints on 1 crisp white A4 page regardless of dark mode.
 */
function printPhysicalPaceBand({
  raceLabel,
  finishTime,
  avgPaceLabel,
  strategyLabel,
  rows,
  labels,
}: {
  raceLabel: string;
  finishTime: string;
  avgPaceLabel: string;
  strategyLabel: string;
  rows: DisplaySplitRow[];
  labels: PaceBandLabels;
}) {
  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.setAttribute("aria-hidden", "true");
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    iframe.remove();
    return;
  }

  const twoColumns = rows.length > 22;
  const half = twoColumns ? Math.ceil(rows.length / 2) : rows.length;
  const leftRows = rows.slice(0, half);
  const rightRows = twoColumns ? rows.slice(half) : [];

  const renderRows = (colRows: DisplaySplitRow[]) =>
    colRows
      .map((row) => {
        const label = row.isFinish ? labels.finish : row.label;
        const elapsed = formatClock(row.displayElapsedSec);
        const split = formatClock(row.displaySplitSec);
        const cls = row.isFinish ? ' class="finish"' : "";
        return twoColumns
          ? `<tr${cls}><td>${escapeHtml(label)}</td><td class="num">${elapsed}</td></tr>`
          : `<tr${cls}><td>${escapeHtml(label)}</td><td class="num">${split}</td><td class="num strong">${elapsed}</td></tr>`;
      })
      .join("");

  const tableHtml = twoColumns
    ? `<div class="cols">
        <table>
          <thead><tr><th>${escapeHtml(labels.checkpoint)}</th><th class="num">${escapeHtml(labels.elapsed)}</th></tr></thead>
          <tbody>${renderRows(leftRows)}</tbody>
        </table>
        <table>
          <thead><tr><th>${escapeHtml(labels.checkpoint)}</th><th class="num">${escapeHtml(labels.elapsed)}</th></tr></thead>
          <tbody>${renderRows(rightRows)}</tbody>
        </table>
      </div>`
    : `<table>
        <thead><tr><th>${escapeHtml(labels.checkpoint)}</th><th class="num">${escapeHtml(labels.split)}</th><th class="num">${escapeHtml(labels.elapsed)}</th></tr></thead>
        <tbody>${renderRows(leftRows)}</tbody>
      </table>`;

  const title = `${raceLabel} ${finishTime} Pace Band`;

  doc.open();
  doc.write(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(title)}</title>
    <style>
      @page { size: A4 portrait; margin: 12mm; }
      * { box-sizing: border-box; }
      html, body {
        margin: 0;
        padding: 0;
        background: #ffffff;
        color: #09090b;
        font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, sans-serif;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
      .sheet {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 4mm;
      }
      .instruction {
        margin: 0;
        font-size: 8.5pt;
        color: #52525b;
      }
      .band {
        width: 48mm;
        height: 220mm;
        border: 0.4mm dashed #71717a;
        padding: 2.5mm;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        background: #ffffff;
      }
      .band-head {
        background: #18181b;
        color: #ffffff;
        padding: 2.2mm 2.5mm;
        border-radius: 1mm;
      }
      .kicker {
        margin: 0;
        font-size: 6pt;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        color: #a1a1aa;
      }
      .title {
        margin: 0.8mm 0 0;
        font-size: 9.5pt;
        font-weight: 700;
        line-height: 1.15;
      }
      .meta {
        margin: 0.6mm 0 0;
        font-size: 6.5pt;
        color: #d4d4d8;
      }
      .band-body {
        flex: 1;
        margin: 2mm 0;
        overflow: hidden;
      }
      .cols {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 1.5mm;
      }
      table {
        width: 100%;
        border-collapse: collapse;
        font-size: ${twoColumns ? "6.6pt" : "7.5pt"};
        font-variant-numeric: tabular-nums;
      }
      th {
        text-align: left;
        font-size: 6pt;
        text-transform: uppercase;
        color: #52525b;
        border-bottom: 0.35mm solid #18181b;
        padding: 0.7mm 0.4mm;
      }
      td {
        padding: ${twoColumns ? "0.55mm 0.4mm" : "0.75mm 0.4mm"};
        border-bottom: 0.2mm solid #e4e4e7;
        color: #09090b;
      }
      tr.finish td {
        background: #f4f4f5;
        font-weight: 700;
        border-bottom: 0.35mm solid #18181b;
      }
      .num {
        text-align: right;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      }
      .strong {
        font-weight: 700;
      }
      .tape-tab {
        height: 24mm;
        border-top: 0.35mm dashed #a1a1aa;
        background: repeating-linear-gradient(
          -45deg,
          #fafafa,
          #fafafa 2mm,
          #f4f4f5 2mm,
          #f4f4f5 4mm
        );
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 1mm;
        text-align: center;
      }
      .tape-label {
        font-size: 6.5pt;
        font-weight: 700;
        letter-spacing: 0.08em;
        color: #52525b;
      }
      .brand {
        font-size: 6.5pt;
        font-weight: 700;
        color: #18181b;
      }
    </style>
  </head>
  <body>
    <div class="sheet">
      <p class="instruction">Print at 100% scale (actual size: 220 mm × 48 mm) · ${escapeHtml(labels.cutLine)} · Wrap around wrist &amp; secure with clear tape.</p>
      <div class="band">
        <div class="band-head">
          <p class="kicker">${escapeHtml(labels.bandTitle)}</p>
          <p class="title">${escapeHtml(raceLabel)} · ${escapeHtml(finishTime)}</p>
          <p class="meta">${escapeHtml(avgPaceLabel)} · ${escapeHtml(strategyLabel)}</p>
        </div>
        <div class="band-body">${tableHtml}</div>
        <div class="tape-tab">
          <span class="tape-label">TAPE / OVERLAP HERE</span>
          <span class="brand">trainingload.ai</span>
        </div>
      </div>
    </div>
  </body>
</html>`);
  doc.close();

  window.requestAnimationFrame(() => {
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
    window.setTimeout(() => iframe.remove(), 1000);
  });
}

export function PaceBandExporter({
  raceLabel,
  finishTime,
  avgPaceLabel,
  strategyLabel,
  rows,
  labels,
  fileSlug = "race",
  disabled = false,
}: {
  raceLabel: string;
  finishTime: string;
  avgPaceLabel: string;
  strategyLabel: string;
  rows: DisplaySplitRow[] | null;
  labels: PaceBandLabels;
  fileSlug?: string;
  disabled?: boolean;
}) {
  const canExport = !disabled && rows != null && rows.length > 0;

  const buildDataUrl = () => {
    if (!canExport || !rows) return null;
    const canvas = renderPaceBandCanvas({
      raceLabel,
      finishTime,
      avgPaceLabel,
      strategyLabel,
      rows,
      labels,
    });
    return canvas.toDataURL("image/png");
  };

  const onDownloadPng = () => {
    const dataUrl = buildDataUrl();
    if (!dataUrl) return;
    const link = document.createElement("a");
    const safeSlug = fileSlug.toLowerCase().replace(/[^a-z0-9-]+/g, "-");
    link.download = `trainingload-pace-band-${safeSlug}.png`;
    link.href = dataUrl;
    link.click();
    trackToolEvent("tool_result_copied", "running_pace_calculator", {
      action: "download_pace_band_png",
    });
  };

  const onPrintBand = () => {
    if (!canExport || !rows) return;
    trackToolEvent("tool_result_copied", "running_pace_calculator", {
      action: "print_pace_band",
    });
    printPhysicalPaceBand({
      raceLabel,
      finishTime,
      avgPaceLabel,
      strategyLabel,
      rows,
      labels,
    });
  };

  return (
    <div className={styles.actions}>
      <Button
        type="button"
        variant="outline"
        size="default"
        onClick={onDownloadPng}
        disabled={!canExport}
      >
        <Download className="size-4 shrink-0" aria-hidden />
        {labels.downloadPng}
      </Button>
      <Button
        type="button"
        variant="outline"
        size="default"
        onClick={onPrintBand}
        disabled={!canExport}
      >
        <Scissors className="size-4 shrink-0" aria-hidden />
        {labels.printBand}
      </Button>
    </div>
  );
}
