"use client";

import { createContext, useContext } from "react";

export const WorkspaceToolbarOutletContext = createContext<
  ((node: HTMLDivElement | null) => void) | null
>(null);

/**
 * Portal target for MainAppShell's WorkspaceToolbar. When mounted inside a
 * split workspace (such as /ai-coach), the shell toolbar moves into this
 * container so adjacent panes can span to the top edge of the workspace.
 */
export function WorkspaceToolbarOutlet() {
  const attach = useContext(WorkspaceToolbarOutletContext);
  if (!attach) return null;
  return <div ref={attach} data-workspace-toolbar-outlet="" className="shrink-0" />;
}
