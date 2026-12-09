"use client";
import type { ReactNode } from "react";
export function MobileRouteTransition({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-full min-h-0 w-full flex-1 flex-col">
      {children}
    </div>
  );
}
