"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import {
  BarbellIcon,
  MedalIcon,
  PersonSimpleBikeIcon,
  PersonSimpleRunIcon,
  PersonSimpleSwimIcon,
} from "@phosphor-icons/react";
import { PreferenceHorizontalIcon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import type { HomeWorkbenchPresetId } from "@shared/home-workbench";
import { useMobileNavigation } from "@/components/mobile-app/components/MobileNavigationProvider";
import { MobileTopBarAction } from "@/components/mobile-app/components/MobileTopBar";
import ThemeLogo from "@/components/ui/ThemeLogo";
import type { useHomeWorkbenchConfig } from "@/hooks/useHomeWorkbenchConfig";

import { useEditorModule } from "./useEditorModule";

const loadEditor = () => import("./MobileDashboardEditorSheet");

const MobilePresetSheet = dynamic(
  () =>
    import("./MobilePresetSheet").then((module) => module.MobilePresetSheet),
  { ssr: false },
);

type WorkbenchHook = ReturnType<typeof useHomeWorkbenchConfig>;

type HeaderBridgeSnapshot = {
  isHydrated: boolean;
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
        snapshot.isHydrated === next.isHydrated &&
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

function PresetSportIcon({ presetId }: { presetId: HomeWorkbenchPresetId }) {
  const iconProps = {
    weight: "regular" as const,
    "aria-hidden": true as const,
  };
  switch (presetId) {
    case "running":
      return <PersonSimpleRunIcon {...iconProps} />;
    case "cycling":
      return <PersonSimpleBikeIcon {...iconProps} />;
    case "swimming":
      return <PersonSimpleSwimIcon {...iconProps} />;
    case "triathlon":
      return <MedalIcon {...iconProps} />;
    case "strength":
      return <BarbellIcon {...iconProps} />;
  }
}

function MobileHomePresetTrigger({ store }: { store: HeaderBridgeStore }) {
  const t = useTranslations("V2HomePage.workbenchConfigurator");
  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  const presetLabel = t(`presetNames.${snapshot.presetId}`);
  const label = `${t("switchPresetAria")}: ${presetLabel}`;

  return (
    <MobileTopBarAction
      edge="leading"
      data-mobile-home-preset-trigger="true"
      data-preset-id={snapshot.presetId}
      aria-haspopup="dialog"
      aria-expanded={snapshot.presetSheetOpen}
      aria-label={label}
      title={label}
      disabled={!snapshot.isHydrated}
      onClick={snapshot.onOpenPresets}
    >
      <PresetSportIcon presetId={snapshot.presetId} />
    </MobileTopBarAction>
  );
}

function MobileHomeEditTrigger({ store }: { store: HeaderBridgeStore }) {
  const t = useTranslations("V2HomePage.workbenchConfigurator");
  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  const label = t("editDashboardAria");

  return (
    <MobileTopBarAction
      edge="trailing"
      data-mobile-home-edit-trigger="true"
      aria-label={label}
      title={label}
      disabled={!snapshot.isHydrated}
      onClick={snapshot.onOpenEditor}
    >
      <HugeIcon icon={PreferenceHorizontalIcon} aria-hidden="true" />
    </MobileTopBarAction>
  );
}

export function MobileHomeHeaderControls({
  workbench,
}: {
  workbench: WorkbenchHook;
}) {
  const [presetSheetOpen, setPresetSheetOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const editor = useEditorModule(editorOpen, loadEditor);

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
      isHydrated: workbench.isHydrated,
      presetId: workbench.config.presetId,
      presetSheetOpen: false,
      onOpenPresets: handleOpenPresets,
      onOpenEditor: handleOpenEditor,
    }),
  );

  useEffect(() => {
    store.update({
      isHydrated: workbench.isHydrated,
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
    workbench.isHydrated,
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
      {presetSheetOpen ? (
        <MobilePresetSheet
          open={presetSheetOpen}
          onOpenChange={setPresetSheetOpen}
          workbench={workbench}
        />
      ) : null}
      {editorOpen && editor ? (
        <editor.MobileDashboardEditorSheet
          open={editorOpen}
          onCancel={handleCancelEditor}
          onSave={handleSaveEditor}
          workbench={workbench}
        />
      ) : null}
    </>
  );
}
