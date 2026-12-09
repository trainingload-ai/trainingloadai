import { createContext } from "react";

export const CoachCourseReviewContext = createContext<{
  reanalyze: (decision: { id: string; planId: string }) => Promise<void>;
} | null>(null);
