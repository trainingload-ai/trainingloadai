import { notFound } from "next/navigation";
import { CoachSidebarPreview } from "../(main)/ai-coach/preview/coach-sidebar-preview";

export default function CoachPreviewPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <CoachSidebarPreview />;
}
