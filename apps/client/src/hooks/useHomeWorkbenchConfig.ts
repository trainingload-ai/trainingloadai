"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocale } from "next-intl";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  buildHomeWorkbenchPreset,
  parseHomeWorkbenchConfig,
  type HomeSectionSpan,
  type HomeWidgetItem,
  type HomeWidgetSpan,
  type HomeWorkbenchConfig,
  type HomeWorkbenchPresetId,
  type HomeWorkbenchSection,
} from "@shared/home-workbench";
import {
  getUserProfile,
  getUserSettings,
  updateUserSetting,
} from "@/api/settings";
import { usePublicDemo } from "@/public-demo/public-demo-provider";

const LOCAL_STORAGE_KEY = "home-workbench-layout-v4";

function readLocalRaw(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(LOCAL_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeLocalRaw(value: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, value);
  } catch {
    // Ignore storage failures.
  }
}

export type HomeWorkbenchColumn = "left" | "right";

export function useHomeWorkbenchConfig() {
  const locale = useLocale();
  const queryClient = useQueryClient();
  const publicDemo = usePublicDemo();

  const { data: settings } = useQuery({
    queryKey: ["user-settings"],
    queryFn: () => getUserSettings(),
    staleTime: 60_000,
    enabled: !publicDemo.active,
  });
  const { data: profile } = useQuery({
    queryKey: ["user-profile", "home-workbench"],
    queryFn: () => getUserProfile(),
    staleTime: 60_000,
    enabled: !publicDemo.active,
  });
  const preferredSports = profile?.preferredSports ?? null;

  const [localRaw, setLocalRaw] = useState<string | null>(null);
  useEffect(() => {
    setLocalRaw(readLocalRaw());
  }, []);

  const remoteRaw = settings?.HOME_WORKBENCH_LAYOUT ?? null;
  const resolvedDefault = useMemo(
    () =>
      parseHomeWorkbenchConfig(
        remoteRaw ?? localRaw,
        preferredSports,
        locale,
      ),
    [localRaw, locale, preferredSports, remoteRaw],
  );

  const [savedConfig, setSavedConfig] =
    useState<HomeWorkbenchConfig>(resolvedDefault);
  const [draftConfig, setDraftConfig] = useState<HomeWorkbenchConfig | null>(
    null,
  );

  useEffect(() => {
    setSavedConfig(resolvedDefault);
  }, [resolvedDefault]);

  const isEditing = draftConfig !== null;
  const config = draftConfig ?? savedConfig;

  const updateDraft = useCallback(
    (updater: (current: HomeWorkbenchConfig) => HomeWorkbenchConfig) => {
      setDraftConfig((prev) => updater(prev ?? savedConfig));
    },
    [savedConfig],
  );

  const startEditing = useCallback(() => {
    setDraftConfig(savedConfig);
  }, [savedConfig]);

  const previewPreset = useCallback(
    (presetId: HomeWorkbenchPresetId) => {
      setDraftConfig(buildHomeWorkbenchPreset(presetId, locale));
    },
    [locale],
  );

  const cancelEditing = useCallback(() => {
    setDraftConfig(null);
  }, []);

  const saveEditing = useCallback(() => {
    if (!draftConfig) return;
    const next = draftConfig;
    setSavedConfig(next);
    setDraftConfig(null);
    const serialized = JSON.stringify(next);
    writeLocalRaw(serialized);
    if (publicDemo.active) return;
    void updateUserSetting("HOME_WORKBENCH_LAYOUT", serialized)
      .then(() => {
        void queryClient.invalidateQueries({ queryKey: ["user-settings"] });
      })
      .catch(() => {
        // Keep local optimistic state if network fails.
      });
  }, [draftConfig, publicDemo.active, queryClient]);

  const sectionsKey = (col: HomeWorkbenchColumn) =>
    col === "left" ? "leftSections" : "rightSections";

  const addSection = useCallback(
    (col: HomeWorkbenchColumn, title: string) => {
      const trimmed = title.trim();
      if (!trimmed) return;
      const key = sectionsKey(col);
      const section: HomeWorkbenchSection = {
        id: `${col === "left" ? "sec" : "rsec"}-${Date.now()}`,
        title: trimmed,
        widgets: [],
      };
      updateDraft((curr) => ({
        ...curr,
        [key]: [...curr[key], section],
      }));
    },
    [updateDraft],
  );

  const renameSection = useCallback(
    (col: HomeWorkbenchColumn, sectionId: string, title: string) => {
      const key = sectionsKey(col);
      updateDraft((curr) => ({
        ...curr,
        [key]: curr[key].map((s) => (s.id === sectionId ? { ...s, title } : s)),
      }));
    },
    [updateDraft],
  );

  const removeSection = useCallback(
    (col: HomeWorkbenchColumn, sectionId: string) => {
      const key = sectionsKey(col);
      updateDraft((curr) => ({
        ...curr,
        [key]: curr[key].filter(
          (s) => s.id !== sectionId || Boolean(s.lockedPreset),
        ),
      }));
    },
    [updateDraft],
  );

  const reorderSections = useCallback(
    (col: HomeWorkbenchColumn, activeId: string, overId: string) => {
      if (activeId === overId) return;
      const key = sectionsKey(col);
      updateDraft((curr) => {
        const list = [...curr[key]];
        const oldIndex = list.findIndex((s) => s.id === activeId);
        const newIndex = list.findIndex((s) => s.id === overId);
        if (oldIndex < 0 || newIndex < 0) return curr;
        const [moved] = list.splice(oldIndex, 1);
        list.splice(newIndex, 0, moved);
        return { ...curr, [key]: list };
      });
    },
    [updateDraft],
  );

  const setSectionSpan = useCallback(
    (col: HomeWorkbenchColumn, sectionId: string, span: HomeSectionSpan) => {
      const key = sectionsKey(col);
      updateDraft((curr) => ({
        ...curr,
        [key]: curr[key].map((s) =>
          s.id === sectionId && !s.lockedPreset ? { ...s, span } : s,
        ),
      }));
    },
    [updateDraft],
  );

  const moveSection = useCallback(
    (col: HomeWorkbenchColumn, sectionId: string, direction: -1 | 1) => {
      const key = sectionsKey(col);
      updateDraft((curr) => {
        const list = [...curr[key]];
        const idx = list.findIndex((s) => s.id === sectionId);
        const nextIdx = idx + direction;
        if (idx < 0 || nextIdx < 0 || nextIdx >= list.length) return curr;
        const [moved] = list.splice(idx, 1);
        list.splice(nextIdx, 0, moved);
        return { ...curr, [key]: list };
      });
    },
    [updateDraft],
  );

  const addWidgetToSection = useCallback(
    (
      col: HomeWorkbenchColumn,
      sectionId: string,
      widget: Omit<HomeWidgetItem, "id">,
    ) => {
      const key = sectionsKey(col);
      const item: HomeWidgetItem = {
        ...widget,
        id: `w-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        span: col === "right" ? 1 : widget.span,
      };
      updateDraft((curr) => ({
        ...curr,
        [key]: curr[key].map((s) =>
          s.id === sectionId ? { ...s, widgets: [...s.widgets, item] } : s,
        ),
      }));
    },
    [updateDraft],
  );

  const setWidgetSpan = useCallback(
    (
      col: HomeWorkbenchColumn,
      sectionId: string,
      widgetId: string,
      span: HomeWidgetSpan,
    ) => {
      const key = sectionsKey(col);
      updateDraft((curr) => ({
        ...curr,
        [key]: curr[key].map((s) =>
          s.id === sectionId
            ? {
                ...s,
                widgets: s.widgets.map((w) =>
                  w.id === widgetId ? { ...w, span } : w,
                ),
              }
            : s,
        ),
      }));
    },
    [updateDraft],
  );

  const reorderWidgets = useCallback(
    (
      col: HomeWorkbenchColumn,
      sectionId: string,
      activeId: string,
      overId: string,
    ) => {
      if (activeId === overId) return;
      const key = sectionsKey(col);
      updateDraft((curr) => ({
        ...curr,
        [key]: curr[key].map((s) => {
          if (s.id !== sectionId) return s;
          const list = [...s.widgets];
          const oldIndex = list.findIndex((w) => w.id === activeId);
          const newIndex = list.findIndex((w) => w.id === overId);
          if (oldIndex < 0 || newIndex < 0) return s;
          const [moved] = list.splice(oldIndex, 1);
          list.splice(newIndex, 0, moved);
          return { ...s, widgets: list };
        }),
      }));
    },
    [updateDraft],
  );

  const removeWidget = useCallback(
    (col: HomeWorkbenchColumn, sectionId: string, widgetId: string) => {
      const key = sectionsKey(col);
      updateDraft((curr) => ({
        ...curr,
        [key]: curr[key].map((s) =>
          s.id === sectionId
            ? { ...s, widgets: s.widgets.filter((w) => w.id !== widgetId) }
            : s,
        ),
      }));
    },
    [updateDraft],
  );

  return {
    config,
    isEditing,
    startEditing,
    previewPreset,
    saveEditing,
    cancelEditing,
    addSection,
    renameSection,
    removeSection,
    moveSection,
    reorderSections,
    setSectionSpan,
    addWidgetToSection,
    setWidgetSpan,
    reorderWidgets,
    removeWidget,
  };
}
