"use client";

import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useViewerSession } from "@/public-demo/use-viewer-session";
import { connectCoachCourseChangeSync } from "@/app/[locale]/(main)/ai-coach/coach-course-change-sync";

export function CoachCourseChangeSync() {
  const client = useQueryClient();
  const { data: session } = useViewerSession();
  useEffect(() => {
    if (session?.user?.id)
      return connectCoachCourseChangeSync(client, session.user.id);
  }, [client, session?.user?.id]);
  return null;
}
