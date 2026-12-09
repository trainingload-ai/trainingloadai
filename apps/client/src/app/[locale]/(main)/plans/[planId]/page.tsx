"use client";

import { useEffect } from "react";
import { useRouter } from "@/i18n/navigation";

export default function PlanDetailRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/calendar");
  }, [router]);

  return null;
}
