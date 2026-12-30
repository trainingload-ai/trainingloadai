"use client";

import { useCallback, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { moveHomeWidget, type WidgetDrop } from "./home-widget-move";
import { storeChartChanges, type ChartChanges, type ChartDraft } from "./home-chart-preferences";
import { useLocale, useTranslations } from "next-intl";
import {
  useMutation,
  useQuery,
  useQueryClient,
  type Query,
} from "@tanstack/react-query";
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

  const queryCache = queryClient.getQueryCache();
  const { data: settings, isError: settingsError, refetch: refetchSettings } = useQuery({
    queryKey: queryKeys.user.settings(),
    queryFn: () => getUserSettings(),
    staleTime: 60_000,
    enabled: !publicDemo.active,
  });
  const settingsEntry = queryCache.find({
    queryKey: queryKeys.user.settings(),
    exact: true,
  });
  const {
    data: profile,
    isPending: loadingProfile,
    isError: profileError,
    refetch: refetchProfile,
  } = useQuery({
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

  // Cloud HOME_WORKBENCH_LAYOUT is the single source of truth; never read or write localStorage.
  const remoteRaw = publicDemo.active
    ? null
    : isClientHydrated && settings !== undefined
      ? (settings.HOME_WORKBENCH_LAYOUT ?? null)
      : (options?.initialWorkbenchLayout ?? null);

  const hasFallbackPreferredSports = options?.fallbackPreferredSports != null;
  const needsProfilePreference =
    !publicDemo.active &&
    remoteRaw == null &&
    !hasFallbackPreferredSports;
  const profileUnavailable =
    needsProfilePreference && profileError && profile == null;
  // Prevent editing a fallback layout before the user's saved presets arrive,
  // or when deriving the initial preset from preferredSports failed.
  const isHydrated =
    publicDemo.active ||
    (isClientHydrated &&
      settings != null &&
      (!needsProfilePreference || (!loadingProfile && !profileUnavailable)));
  const settingsUnavailable =
    !publicDemo.active &&
    ((settingsError && settings == null) || profileUnavailable);
  const preferredSports =
    isClientHydrated && profile !== undefined
      ? (profile.preferredSports ?? null)
      : (options?.fallbackPreferredSports ?? null);

  const resolvedDefault = useMemo(
    () =>
      parseHomeWorkbenchConfig(remoteRaw, preferredSports, locale, {
        translateSectionTitle,
      }),
    [locale, preferredSports, remoteRaw, translateSectionTitle],
  );

  const [demoLayout, setDemoLayout] = useState<HomeWorkbenchConfig | null>(null);
  const [draftConfig, setDraftConfig] = useState<HomeWorkbenchConfig | null>(null);
  const [chartChanges, setChartChanges] = useState<ChartChanges>({});
  const [failedCharts, setFailedCharts] = useState<ChartChanges>();
  const commitCharts = useCallback((changes?: ChartChanges) => {
    if (!changes || !Object.keys(changes).length) return;
    try {
      storeChartChanges(changes);
      setFailedCharts(undefined);
    } catch {
      setFailedCharts(changes);
    }
  }, []);
  const chartDraft = useMemo<ChartDraft | undefined>(() => draftConfig ? ({
    changes: chartChanges,
    set: (key, value) => setChartChanges(previous => ({ ...previous, [key]: value })),
  }) : undefined, [chartChanges, draftConfig]);

  const [pending, setPending] = useState<HomeWorkbenchConfig | null>(null);
  const saveSeqRef = useRef(0);
  const { mutate: save, isError, variables } = useMutation({
    scope: { id: "home-workbench-layout" },
    mutationFn: async ({
      next,
      owner,
    }: {
      next: HomeWorkbenchConfig;
      owner: Query | undefined;
      seq: number;
      charts?: ChartChanges;
    }) => {
      const queryKey = queryKeys.user.settings();
      if (!owner || queryCache.find({ queryKey, exact: true }) !== owner) {
        return null;
      }
      const serialized = JSON.stringify(next);
      await updateUserSetting("HOME_WORKBENCH_LAYOUT", serialized);
      return serialized;
    },
    onSuccess: async (serialized, { owner, charts }) => {
      const queryKey = queryKeys.user.settings();
      if (!serialized || !owner || queryCache.find({ queryKey, exact: true }) !== owner) {
        return;
      }
      await queryClient.cancelQueries({ queryKey, exact: true });
      if (queryCache.find({ queryKey, exact: true }) !== owner) {
        return;
      }
      commitCharts(charts);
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
  const canExplicitlySelectPreset =
    publicDemo.active || (isClientHydrated && settings != null);
  const persistConfig = useCallback(
    (
      next: HomeWorkbenchConfig,
      options?: { onSaved?: () => void; allowWithoutProfile?: boolean; charts?: ChartChanges },
    ) => {
      const canWrite = options?.allowWithoutProfile
        ? canExplicitlySelectPreset
        : isHydrated;
      if (!canWrite) return;
      const normalized = saveHomeWorkbenchConfig(next, locale, translateSectionTitle);
      if (publicDemo.active) {
        setDemoLayout(normalized);
        commitCharts(options?.charts);
        options?.onSaved?.();
        return;
      }
      const owner = settingsEntry;
      const queryKey = queryKeys.user.settings();
      if (!owner || queryCache.find({ queryKey, exact: true }) !== owner) {
        return;
      }
      const seq = ++saveSeqRef.current;
      setPending(normalized);
      save(
        { next: normalized, owner, seq, charts: options?.charts },
        {
          onSuccess: (serialized) => {
            if (seq === saveSeqRef.current) {
              setPending(null);
            }
            if (
              serialized &&
              seq === saveSeqRef.current &&
              queryCache.find({ queryKey, exact: true }) === owner
            ) {
              options?.onSaved?.();
            }
          },
        },
      );
    },
    [
      canExplicitlySelectPreset,
      commitCharts,
      isHydrated,
      locale,
      publicDemo.active,
      queryCache,
      save,
      settingsEntry,
      translateSectionTitle,
    ],
  );

  const updateDraft = useCallback(
    (updater: (current: HomeWorkbenchConfig) => HomeWorkbenchConfig) => {
      setDraftConfig((prev) => updater(prev ?? savedConfig));
    },
    [savedConfig],
  );

  const startEditing = useCallback(() => {
    if (isHydrated) {
      setChartChanges({});
      setDraftConfig(savedConfig);
    }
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
      persistConfig(next, { allowWithoutProfile: true });
    },
    [draftConfig, locale, persistConfig, savedConfig, translateSectionTitle],
  );

  const previewPreset = selectPreset;

  const resetCurrentPreset = useCallback(
    (onSaved?: () => void) => {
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
      persistConfig(next, { onSaved });
    },
    [draftConfig, locale, persistConfig, savedConfig, translateSectionTitle],
  );

  const cancelEditing = useCallback(() => {
    setChartChanges({});
    setDraftConfig(null);
  }, []);

  const saveEditing = useCallback(() => {
    if (!draftConfig) return;
    const next = draftConfig;
    setDraftConfig(null);
    persistConfig(next, { charts: chartChanges });
    setChartChanges({});
  }, [chartChanges, draftConfig, persistConfig]);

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
    (col: HomeWorkbenchColumn, activeId: string, drop: WidgetDrop) => {
      const key = sectionsKey(col);
      updateDraft((curr) => {
        const sections = moveHomeWidget(curr[key], activeId, drop);
        return sections === curr[key] ? curr : { ...curr, [key]: sections };
      });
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
    profileUnavailable,
    retrySettings: useCallback(() => {
      if (settingsError && settings == null) {
        void refetchSettings();
        return;
      }
      if (profileUnavailable) {
        void refetchProfile();
      }
    }, [profileUnavailable, refetchProfile, refetchSettings, settings, settingsError]),
    ...(chartDraft ? { chartDraft } : {}),
    saveFailed: isError || !!failedCharts,
    retrySave: useCallback(() => {
      if (failedCharts) commitCharts(failedCharts);
      if (isError && variables) {
        const seq = ++saveSeqRef.current;
        save(
          { ...variables, seq },
          {
            onSuccess: () => {
              if (seq === saveSeqRef.current) setPending(null);
            },
          },
        );
      }
    }, [commitCharts, failedCharts, isError, save, variables]),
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
