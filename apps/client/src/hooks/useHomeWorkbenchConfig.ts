"use client";

import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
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
} from "@shared/home-workbench";
import {
  getUserProfile,
  getUserSettings,
  updateUserSetting,
  type UserSettings,
} from "@/api/settings";
import { queryKeys } from "@/lib/query-keys";
import { usePublicDemo } from "@/public-demo/public-demo-provider";

const subscribeNoop = () => () => {};
const getClientHydratedSnapshot = () => true;
const getServerHydratedSnapshot = () => false;

export type HomeWorkbenchColumn = "left" | "right";

export type UseHomeWorkbenchConfigOptions = {
  /** Initial SSR/home-payload preferredSports used until the profile query settles. */
  fallbackPreferredSports?: readonly string[] | null;
  /** Initial SSR/home-payload HOME_WORKBENCH_LAYOUT JSON string for hydration consistency. */
  initialWorkbenchLayout?: string | null;
};

export function useHomeWorkbenchConfig(
  options?: UseHomeWorkbenchConfigOptions,
) {
  const locale = useLocale();
  const tSections = useTranslations("V2HomePage.workbenchSections");
  const queryClient = useQueryClient();
  const publicDemo = usePublicDemo();

  const translateSectionTitle = useCallback(
    (key: HomeWorkbenchSectionTitleKey) => tSections(key),
    [tSections],
  );

  const { data: settings, isError: settingsError } = useQuery({
    queryKey: queryKeys.user.settings(),
    queryFn: () => getUserSettings(),
    staleTime: 60_000,
    enabled: !publicDemo.active,
  });
  const { data: profile, isPending: loadingProfile } = useQuery({
    queryKey: queryKeys.user.profile(),
    queryFn: () => getUserProfile(),
    staleTime: 60_000,
    enabled: !publicDemo.active,
  });

  // Streaming SSR shell components (e.g. SettingsBootstrap) can populate the
  // shared QueryClient cache before (main)/page's <Suspense> subtree hydrates.
  // Keep SSR and the initial hydration pass locked to server-supplied props so
  // client hydration never diverges from SSR HTML (React #418).
  const isClientHydrated = useSyncExternalStore(
    subscribeNoop,
    getClientHydratedSnapshot,
    getServerHydratedSnapshot,
  );

  // Prevent editing a fallback layout before the user's saved presets arrive.
  const isHydrated =
    publicDemo.active || (isClientHydrated && settings != null && !loadingProfile);
  const settingsUnavailable = !publicDemo.active && settingsError && settings == null;
  const preferredSports =
    isClientHydrated && profile !== undefined
      ? (profile.preferredSports ?? null)
      : (options?.fallbackPreferredSports ?? null);

  // Cloud HOME_WORKBENCH_LAYOUT is the single source of truth; never read or write localStorage.
  const remoteRaw = publicDemo.active
    ? null
    : isClientHydrated && settings !== undefined
      ? (settings.HOME_WORKBENCH_LAYOUT ?? null)
      : (options?.initialWorkbenchLayout ?? null);

  const resolvedDefault = useMemo(
    () =>
      parseHomeWorkbenchConfig(remoteRaw, preferredSports, locale, {
        translateSectionTitle,
      }),
    [locale, preferredSports, remoteRaw, translateSectionTitle],
  );

  const [demoLayout, setDemoLayout] = useState<HomeWorkbenchConfig | null>(null);
  const [draftConfig, setDraftConfig] = useState<HomeWorkbenchConfig | null>(null);
  const [pending, setPending] = useState<HomeWorkbenchConfig | null>(null);
  const { mutate: save, isError, variables } = useMutation({
    scope: { id: "home-workbench-layout" },
    mutationFn: async (next: HomeWorkbenchConfig) => {
      const serialized = JSON.stringify(next);
      await updateUserSetting("HOME_WORKBENCH_LAYOUT", serialized);
      return serialized;
    },
    onSuccess: async (serialized) => {
      const queryKey = queryKeys.user.settings();
      await queryClient.cancelQueries({ queryKey, exact: true });
      queryClient.setQueryData<UserSettings>(queryKey, (prev) =>
        prev ? { ...prev, HOME_WORKBENCH_LAYOUT: serialized } : prev,
      );
    },
  });
  // The draft stays editable and the account cache contains only confirmed writes.
  const savedConfig = publicDemo.active
    ? demoLayout ?? resolvedDefault
    : pending ?? resolvedDefault;
  const isEditing = draftConfig !== null;
  const config = draftConfig ?? savedConfig;
  const persistConfig = useCallback(
    (next: HomeWorkbenchConfig) => {
      if (!isHydrated) return;
      const normalized = saveHomeWorkbenchConfig(next, locale, translateSectionTitle);
      if (publicDemo.active) setDemoLayout(normalized);
      else {
        setPending(normalized);
        save(normalized, { onSuccess: () => setPending(null) });
      }
    },
    [isHydrated, locale, publicDemo.active, save, translateSectionTitle],
  );

  const updateDraft = useCallback(
    (updater: (current: HomeWorkbenchConfig) => HomeWorkbenchConfig) => {
      setDraftConfig((prev) => updater(prev ?? savedConfig));
    },
    [savedConfig],
  );

  const startEditing = useCallback(() => {
    if (isHydrated) setDraftConfig(savedConfig);
  }, [isHydrated, savedConfig]);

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
    isHydrated,
    settingsUnavailable,
    saveFailed: isError,
    retrySave: useCallback(() => {
      if (isError && variables) save(variables, { onSuccess: () => setPending(null) });
    }, [isError, save, variables]),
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
