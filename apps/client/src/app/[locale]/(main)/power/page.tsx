"use client";

import { Suspense, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { useRouter } from "@/i18n/navigation";

function PowerRedirectContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("section", "power");
    router.replace(`/?${params.toString()}`);
  }, [router, searchParams]);

  return null;
}

export default function PowerRedirectPage() {
  return (
    <Suspense fallback={null}>
      <PowerRedirectContent />
    </Suspense>
  );
}
