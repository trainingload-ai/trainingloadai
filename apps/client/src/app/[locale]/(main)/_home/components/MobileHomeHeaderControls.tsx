"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { useTranslations } from "next-intl";
import type { HomeWorkbenchPresetId } from "@shared/home-workbench";
import { useMobileNavigation } from "@/components/mobile-app/components/MobileNavigationProvider";
import ThemeLogo from "@/components/ui/ThemeLogo";
import type { useHomeWorkbenchConfig } from "@/hooks/useHomeWorkbenchConfig";
import { MobileDashboardEditorSheet } from "./MobileDashboardEditorSheet";
import { MobilePresetSheet } from "./MobilePresetSheet";

type WorkbenchHook = ReturnType<typeof useHomeWorkbenchConfig>;

type HeaderBridgeSnapshot = {
  presetId: HomeWorkbenchPresetId;
  presetSheetOpen: boolean;
  onOpenPresets: () => void;
  onOpenEditor: () => void;
};

type HeaderBridgeStore = {
  getSnapshot: () => HeaderBridgeSnapshot;
  subscribe: (listener: () => void) => () => void;
  update: (next: HeaderBridgeSnapshot) => void;
};

function createHeaderBridgeStore(
  initial: HeaderBridgeSnapshot,
): HeaderBridgeStore {
  let snapshot = initial;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    update: (next) => {
      if (
        snapshot.presetId === next.presetId &&
        snapshot.presetSheetOpen === next.presetSheetOpen &&
        snapshot.onOpenPresets === next.onOpenPresets &&
        snapshot.onOpenEditor === next.onOpenEditor
      ) {
        return;
      }
      snapshot = next;
      listeners.forEach((listener) => listener());
    },
  };
}

function MobileHomePresetTrigger({ store }: { store: HeaderBridgeStore }) {
  const t = useTranslations("V2HomePage.workbenchConfigurator");
  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  const presetLabel = t(`presetNames.${snapshot.presetId}`);

  return (
    <button
      type="button"
      data-mobile-home-preset-trigger="true"
      aria-haspopup="dialog"
      aria-expanded={snapshot.presetSheetOpen}
      aria-label={`${t("switchPresetAria")}: ${presetLabel}`}
      onClick={snapshot.onOpenPresets}
      className="tap-feedback ml-1 inline-flex h-9 min-h-9 max-w-28 items-center gap-1 rounded-full bg-surface px-3 text-mobile-caption font-medium text-foreground transition-colors hover:bg-muted active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="truncate">{presetLabel}</span>
      <ChevronDown
        className="size-3.5 shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
    </button>
  );
}

function MobileHomeEditTrigger({ store }: { store: HeaderBridgeStore }) {
  const t = useTranslations("V2HomePage.workbenchConfigurator");
  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );

  return (
    <button
      type="button"
      data-mobile-home-edit-trigger="true"
      aria-label={t("editDashboardAria")}
      onClick={snapshot.onOpenEditor}
      className="tap-feedback mr-1 inline-flex h-9 min-h-9 shrink-0 items-center gap-1 rounded-full bg-surface px-3 text-mobile-caption font-medium text-foreground transition-colors hover:bg-muted active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <SlidersHorizontal
        className="size-3.5 shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
      <span>{t("editShort")}</span>
    </button>
  );
}

export function MobileHomeHeaderControls({
  workbench,
}: {
  workbench: WorkbenchHook;
}) {
  const [presetSheetOpen, setPresetSheetOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);

  const handleOpenPresets = useCallback(() => {
    setPresetSheetOpen(true);
  }, []);

  const handleOpenEditor = useCallback(() => {
    workbench.startEditing();
    setEditorOpen(true);
  }, [workbench.startEditing]);

  const handleCancelEditor = useCallback(() => {
    workbench.cancelEditing();
    setEditorOpen(false);
  }, [workbench.cancelEditing]);

  const handleSaveEditor = useCallback(() => {
    workbench.saveEditing();
    setEditorOpen(false);
  }, [workbench.saveEditing]);

  const [store] = useState(() =>
    createHeaderBridgeStore({
      presetId: workbench.config.presetId,
      presetSheetOpen: false,
      onOpenPresets: handleOpenPresets,
      onOpenEditor: handleOpenEditor,
    }),
  );

  useEffect(() => {
    store.update({
      presetId: workbench.config.presetId,
      presetSheetOpen,
      onOpenPresets: handleOpenPresets,
      onOpenEditor: handleOpenEditor,
    });
  }, [
    handleOpenEditor,
    handleOpenPresets,
    presetSheetOpen,
    store,
    workbench.config.presetId,
  ]);

  // Register stable slot components once so preset label updates flow through
  // the bridge store without modifying MobileNavigationProvider.
  useMobileNavigation({
    title: <ThemeLogo width={120} height={24} />,
    leading: <MobileHomePresetTrigger store={store} />,
    trailing: <MobileHomeEditTrigger store={store} />,
  });

  return (
    <>
      <MobilePresetSheet
        open={presetSheetOpen}
        onOpenChange={setPresetSheetOpen}
        workbench={workbench}
      />
      <MobileDashboardEditorSheet
        open={editorOpen}
        onCancel={handleCancelEditor}
        onSave={handleSaveEditor}
        workbench={workbench}
      />
    </>
  );
}
