"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import dayjs from "dayjs";
import { useLocale, useTranslations } from "next-intl";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  extractPreferredEnduranceSports,
  getCustomizedHomeWorkbenchPresetIds,
  isHomeWorkbenchPresetCustomized,
  normalizeHomeSectionSpan,
  normalizeHomeWidgetSpan,
  parseHomeWorkbenchConfig,
  resetHomeWorkbenchPreset,
  saveHomeWorkbenchConfig,
  switchHomeWorkbenchPreset,
  type HomeSectionSpan,
  type HomeWidgetItem,
  type HomeWidgetSpan,
  type HomeWorkbenchConfig,
  type HomeWorkbenchPresetId,
  type HomeWorkbenchSection,
  type HomeWorkbenchSectionTitleKey,
  type RecentSportDurationMap,
} from "@shared/home-workbench";
import { getActivityMetricSummary } from "@/api/charts";
import {
  getUserProfile,
  getUserSettings,
  updateUserSetting,
  type UserSettings,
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
  const tSections = useTranslations("V2HomePage.workbenchSections");
  const queryClient = useQueryClient();
  const publicDemo = usePublicDemo();

  const translateSectionTitle = useCallback(
    (key: HomeWorkbenchSectionTitleKey) => tSections(key),
    [tSections],
  );

  const { data: settings, isPending: isSettingsPending } = useQuery({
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
  const [localRawHydrated, setLocalRawHydrated] = useState(false);
  useEffect(() => {
    setLocalRaw(readLocalRaw());
    setLocalRawHydrated(true);
  }, []);

  const remoteRaw = settings?.HOME_WORKBENCH_LAYOUT ?? null;
  const savedRaw = remoteRaw ?? localRaw;

  const enduranceSports = useMemo(
    () => extractPreferredEnduranceSports(preferredSports),
    [preferredSports],
  );
  const twoEnduranceSports =
    enduranceSports.length === 2 ? enduranceSports : null;

  const { data: recentSportDurations } = useQuery<RecentSportDurationMap>({
    queryKey: [
      "home-workbench-recent-sport-durations",
      twoEnduranceSports ? twoEnduranceSports.join(",") : "",
    ],
    staleTime: 5 * 60_000,
    enabled:
      !publicDemo.active &&
      localRawHydrated &&
      !isSettingsPending &&
      !savedRaw &&
      twoEnduranceSports !== null,
    queryFn: async () => {
      if (!twoEnduranceSports) return {};
      const end = dayjs().endOf("day").toISOString();
      const start = dayjs().subtract(27, "day").startOf("day").toISOString();
      const entries = await Promise.all(
        twoEnduranceSports.map(async (sport) => {
          try {
            const res = await getActivityMetricSummary("duration", {
              mode: "range",
              start,
              end,
              sportType: sport,
            });
            const sumFromMeta = Number(res.metadata?.sum);
            if (Number.isFinite(sumFromMeta) && sumFromMeta > 0) {
              return [sport, sumFromMeta] as const;
            }
            const sumFromRows = (res.rows ?? []).reduce(
              (acc, row) => acc + (Number.isFinite(row.value) ? row.value : 0),
              0,
            );
            return [sport, sumFromRows] as const;
          } catch {
            return [sport, 0] as const;
          }
        }),
      );
      return Object.fromEntries(entries) as RecentSportDurationMap;
    },
  });

  const resolvedDefault = useMemo(
    () =>
      parseHomeWorkbenchConfig(savedRaw, preferredSports, locale, {
        recentSportDurations,
        translateSectionTitle,
      }),
    [
      locale,
      preferredSports,
      recentSportDurations,
      savedRaw,
      translateSectionTitle,
    ],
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

  const persistConfig = useCallback(
    (next: HomeWorkbenchConfig) => {
      const normalized = saveHomeWorkbenchConfig(
        next,
        locale,
        translateSectionTitle,
      );
      const serialized = JSON.stringify(normalized);
      setSavedConfig(normalized);
      setLocalRaw(serialized);
      writeLocalRaw(serialized);
      if (publicDemo.active) return;
      queryClient.setQueryData<UserSettings | undefined>(
        ["user-settings"],
        (prev) =>
          prev ? { ...prev, HOME_WORKBENCH_LAYOUT: serialized } : prev,
      );
      void updateUserSetting("HOME_WORKBENCH_LAYOUT", serialized)
        .then(() => {
          void queryClient.invalidateQueries({ queryKey: ["user-settings"] });
        })
        .catch(() => {
          // Keep local optimistic state if network fails.
        });
    },
    [locale, publicDemo.active, queryClient, translateSectionTitle],
  );

  const updateDraft = useCallback(
    (updater: (current: HomeWorkbenchConfig) => HomeWorkbenchConfig) => {
      setDraftConfig((prev) => updater(prev ?? savedConfig));
    },
    [savedConfig],
  );

  const startEditing = useCallback(() => {
    setDraftConfig(savedConfig);
  }, [savedConfig]);

  const selectPreset = useCallback(
    (presetId: HomeWorkbenchPresetId) => {
      if (draftConfig !== null) {
        setDraftConfig(
          switchHomeWorkbenchPreset(
            draftConfig,
            presetId,
            locale,
            translateSectionTitle,
          ),
        );
        return;
      }
      const next = switchHomeWorkbenchPreset(
        savedConfig,
        presetId,
        locale,
        translateSectionTitle,
      );
      persistConfig(next);
    },
    [draftConfig, locale, persistConfig, savedConfig, translateSectionTitle],
  );

  const previewPreset = selectPreset;

  const resetCurrentPreset = useCallback(() => {
    if (draftConfig !== null) {
      setDraftConfig(
        resetHomeWorkbenchPreset(
          draftConfig,
          draftConfig.presetId,
          locale,
          translateSectionTitle,
        ),
      );
      return;
    }
    const next = resetHomeWorkbenchPreset(
      savedConfig,
      savedConfig.presetId,
      locale,
      translateSectionTitle,
    );
    persistConfig(next);
  }, [draftConfig, locale, persistConfig, savedConfig, translateSectionTitle]);

  const cancelEditing = useCallback(() => {
    setDraftConfig(null);
  }, []);

  const saveEditing = useCallback(() => {
    if (!draftConfig) return;
    const next = draftConfig;
    setDraftConfig(null);
    persistConfig(next);
  }, [draftConfig, persistConfig]);

  const isCurrentPresetCustomized = useMemo(
    () =>
      isHomeWorkbenchPresetCustomized(
        config,
        config.presetId,
        locale,
        translateSectionTitle,
      ),
    [config, locale, translateSectionTitle],
  );

  const customizedPresetIds = useMemo(
    () =>
      new Set(
        getCustomizedHomeWorkbenchPresetIds(
          config,
          locale,
          translateSectionTitle,
        ),
      ),
    [config, locale, translateSectionTitle],
  );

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
        [key]: curr[key].map((s) =>
          s.id === sectionId ? { ...s, title, titleKey: undefined } : s,
        ),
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
      const nextSpan = col === "right" ? 2 : normalizeHomeSectionSpan(span);
      updateDraft((curr) => ({
        ...curr,
        [key]: curr[key].map((s) =>
          s.id === sectionId && !s.lockedPreset ? { ...s, span: nextSpan } : s,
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
        span: col === "right" ? 1 : normalizeHomeWidgetSpan(widget.span),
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
      const nextSpan = col === "right" ? 1 : normalizeHomeWidgetSpan(span);
      updateDraft((curr) => ({
        ...curr,
        [key]: curr[key].map((s) =>
          s.id === sectionId
            ? {
                ...s,
                widgets: s.widgets.map((w) =>
                  w.id === widgetId ? { ...w, span: nextSpan } : w,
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
    isCurrentPresetCustomized,
    customizedPresetIds,
    startEditing,
    selectPreset,
    previewPreset,
    resetCurrentPreset,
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
