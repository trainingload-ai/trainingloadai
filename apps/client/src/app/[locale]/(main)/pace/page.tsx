"use client";

import { Suspense, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { useRouter } from "@/i18n/navigation";

function PaceRedirectContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("section", "pace");
    router.replace(`/?${params.toString()}`);
  }, [router, searchParams]);

  return null;
}

export default function PaceRedirectPage() {
  return (
    <Suspense fallback={null}>
      <PaceRedirectContent />
    </Suspense>
  );
}
