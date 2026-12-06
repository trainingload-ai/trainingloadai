import { SectionHeader } from "@/components/ui/section-header";
import type { ReactNode } from "react";

export function Panel({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <section className={className}>{children}</section>;
}

export function SectionTitle({ title }: { title: string }) {
  return <SectionHeader title={title} />;
}
