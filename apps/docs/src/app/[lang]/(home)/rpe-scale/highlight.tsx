"use client";

import { useEffect } from "react";
import {
  DEFAULT_RPE_VALUE,
  getBandIdForRpe,
  parseRpeScaleQuery,
  type RpeBandId,
} from "@/lib/rpe-scale";

export const RPE_SCALE_UPDATED_EVENT = "rpe-scale-updated";

export interface RpeScaleUpdatedDetail {
  rpe: number;
  bandId: RpeBandId;
}

function paintActiveBand(bandId: RpeBandId) {
  const rows = document.querySelectorAll<HTMLElement>("[data-rpe-band]");
  rows.forEach((row) => {
    const isMatch = row.dataset.rpeBand === bandId;
    row.dataset.active = isMatch ? "true" : "false";
    if (isMatch) {
      row.setAttribute("aria-current", "true");
    } else {
      row.removeAttribute("aria-current");
    }
  });
}

export function RpeTableHighlight() {
  useEffect(() => {
    const parsed = parseRpeScaleQuery(window.location.search);
    paintActiveBand(getBandIdForRpe(parsed.rpe ?? DEFAULT_RPE_VALUE));

    const handleUpdate = (event: Event) => {
      const detail = (event as CustomEvent<RpeScaleUpdatedDetail>).detail;
      if (detail?.bandId) {
        paintActiveBand(detail.bandId);
      }
    };

    window.addEventListener(RPE_SCALE_UPDATED_EVENT, handleUpdate);
    return () => {
      window.removeEventListener(RPE_SCALE_UPDATED_EVENT, handleUpdate);
    };
  }, []);

  return null;
}
