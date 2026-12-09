"use client";

import { useEffect } from "react";
import {
  allenCogganCategoryForWkg,
  EFTP_DEFAULT_DURATION_MINUTES,
  EFTP_DEFAULT_LONG_MINUTES,
  EFTP_DEFAULT_LONG_POWER_W,
  EFTP_DEFAULT_POWER_W,
  EFTP_DEFAULT_SHORT_MINUTES,
  EFTP_DEFAULT_SHORT_POWER_W,
  estimateFieldFtp,
  estimateSingleEffortEftp,
  estimateTwoPointCriticalPower,
  ftpWattsPerKg,
  ftpWkgBand,
  parseFtpEftpQuery,
  parseFtpFieldQuery,
  type FtpFieldProtocol,
} from "@/lib/ftp-field";

const SNAP_MS = 700;

function matchFromValues(ftp: number | null, weight: number | null) {
  if (ftp == null || weight == null) return null;
  const wkg = ftpWattsPerKg(ftp, weight);
  if (wkg == null) return null;
  return {
    band: ftpWkgBand(wkg),
    men: allenCogganCategoryForWkg(wkg, "men"),
    women: allenCogganCategoryForWkg(wkg, "women"),
  };
}

function readMatch() {
  const query = parseFtpFieldQuery(window.location.search);
  const weight = query.weight == null ? null : Number(query.weight);
  if (weight == null) return null;

  const eftpQuery = parseFtpEftpQuery(window.location.search);
  if (eftpQuery.tab === "eftp") {
    if (eftpQuery.mode === "twoPoint") {
      const t1 = Number(eftpQuery.shortDuration ?? EFTP_DEFAULT_SHORT_MINUTES);
      const p1 = Number(eftpQuery.shortPower ?? EFTP_DEFAULT_SHORT_POWER_W);
      const t2 = Number(eftpQuery.longDuration ?? EFTP_DEFAULT_LONG_MINUTES);
      const p2 = Number(eftpQuery.longPower ?? EFTP_DEFAULT_LONG_POWER_W);
      const cp = estimateTwoPointCriticalPower(t1, p1, t2, p2);
      return matchFromValues(cp.ok ? cp.cp : null, weight);
    }
    const duration = Number(eftpQuery.duration ?? EFTP_DEFAULT_DURATION_MINUTES);
    const power = Number(eftpQuery.power ?? EFTP_DEFAULT_POWER_W);
    const estimate = estimateSingleEffortEftp(power, duration);
    return matchFromValues(estimate?.eftp ?? null, weight);
  }

  const power = query.power == null ? null : Number(query.power);
  if (power == null) return null;
  const protocol = (query.protocol ?? "20MIN") as FtpFieldProtocol;
  const ftp = estimateFieldFtp(power, protocol);
  return matchFromValues(ftp, weight);
}

function paint(match: ReturnType<typeof readMatch>) {
  document.querySelectorAll("[data-band], [data-category]").forEach((row) => {
    row.classList.remove("isMatch", "isSnap");
    row.removeAttribute("aria-current");
  });
  document.querySelectorAll("[data-sex]").forEach((cell) => {
    cell.classList.remove("isMatchCell");
  });
  if (!match) return;

  const bandRow = document.querySelector(`[data-band="${match.band}"]`);
  bandRow?.classList.add("isMatch");
  bandRow?.setAttribute("aria-current", "true");

  const ids = new Set([match.men, match.women].filter((id) => id !== null));
  for (const id of ids) {
    const row = document.querySelector(`[data-category="${id}"]`);
    row?.classList.add("isMatch");
    row?.setAttribute("aria-current", "true");
  }
  if (match.men) {
    document
      .querySelector(`[data-category="${match.men}"] [data-sex="men"]`)
      ?.classList.add("isMatchCell");
  }
  if (match.women) {
    document
      .querySelector(`[data-category="${match.women}"] [data-sex="women"]`)
      ?.classList.add("isMatchCell");
  }
}

const lastSnapAt = new Map<string, number>();

function snapVisible(sectionId: string) {
  const section = document.getElementById(sectionId);
  if (!section) return;
  const now = Date.now();
  if (now - (lastSnapAt.get(sectionId) ?? 0) < 1200) return;
  const rows = section.querySelectorAll(".isMatch");
  if (rows.length === 0) return;
  lastSnapAt.set(sectionId, now);
  rows.forEach((row) => {
    row.classList.remove("isSnap");
    void (row as HTMLElement).offsetWidth;
    row.classList.add("isSnap");
    window.setTimeout(() => row.classList.remove("isSnap"), SNAP_MS);
  });
}

function sectionIsInView(id: string) {
  const section = document.getElementById(id);
  if (!section) return false;
  const rect = section.getBoundingClientRect();
  return rect.top < window.innerHeight * 0.72 && rect.bottom > 120;
}

export function FtpTableHighlight() {
  useEffect(() => {
    const apply = (
      snapInView: boolean,
      detail?: { ftp?: number | null; weightKg?: number | null },
    ) => {
      const match =
        detail && "ftp" in detail
          ? matchFromValues(detail.ftp ?? null, detail.weightKg ?? null)
          : readMatch();
      paint(match);
      if (!snapInView) return;
      for (const id of ["levels", "categories"]) {
        if (sectionIsInView(id)) snapVisible(id);
      }
    };
    apply(false);
    const onUpdate = (event: Event) => {
      const detail = (
        event as CustomEvent<{ ftp?: number | null; weightKg?: number | null }>
      ).detail;
      apply(true, detail);
    };
    window.addEventListener("ftp-field-updated", onUpdate);

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const top = entry.boundingClientRect.top;
          const bottom = entry.boundingClientRect.bottom;
          if (top < window.innerHeight * 0.62 && bottom > 96) {
            snapVisible(entry.target.id);
          }
        }
      },
      { threshold: [0, 0.15, 0.4] },
    );
    for (const id of ["levels", "categories"]) {
      const section = document.getElementById(id);
      if (section) observer.observe(section);
    }

    return () => {
      window.removeEventListener("ftp-field-updated", onUpdate);
      observer.disconnect();
    };
  }, []);

  return null;
}
