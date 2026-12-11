"use client";

import { Suspense, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { useRouter } from "@/i18n/navigation";

function PmcRedirectContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("section", "pmc");
    router.replace(`/?${params.toString()}`);
  }, [router, searchParams]);

  return null;
}

export default function PmcRedirectPage() {
  return (
    <Suspense fallback={null}>
      <PmcRedirectContent />
    </Suspense>
  );
}
