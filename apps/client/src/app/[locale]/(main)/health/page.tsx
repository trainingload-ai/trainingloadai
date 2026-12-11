"use client";

import { Suspense } from "react";
import { HealthRecordsPage } from "@/components/health/HealthRecordsPage";

export default function Page() {
  return (
    <Suspense fallback={null}>
      <HealthRecordsPage />
    </Suspense>
  );
}
