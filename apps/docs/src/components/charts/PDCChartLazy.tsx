"use client";

import dynamic from "next/dynamic";

export const PDCChart = dynamic(
  () => import("./PDCChart").then((mod) => mod.PDCChart),
  {
    ssr: false,
    loading: () => (
      <div
        className="w-full rounded-compact border border-border bg-card p-4 py-8 shadow-sm"
        aria-busy="true"
      >
        <div className="h-[468px] w-full" />
      </div>
    ),
  },
);
