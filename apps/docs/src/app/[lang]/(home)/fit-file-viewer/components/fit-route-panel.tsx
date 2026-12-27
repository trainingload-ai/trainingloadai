"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo } from "react";
import { Map as MapIcon } from "lucide-react";
import type { RouteTerrainStudioAnalytics } from "@/components/tools/route-terrain-studio/route-terrain-studio";
import {
  bucketDurationMs,
  bucketPointCount,
  bucketPrivacyTrimMeters,
  bucketReliefExaggeration,
  trackFitViewerEvent,
  type FitEntrySource,
} from "@/lib/fit-viewer-telemetry";

import { fitViewModelToRouteTerrainTrack } from "../fit-route-adapter";
import type { FitFileViewerPageMessages } from "../fit-view-copy";
import type { FitViewModel } from "../fit-view-model";

const RouteTerrainStudio = dynamic(
  () =>
    import("@/components/tools/route-terrain-studio").then(
      (module) => module.RouteTerrainStudio,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="h-[460px] animate-pulse rounded-card bg-surface motion-reduce:animate-none sm:h-[620px]" />
    ),
  },
);

export function FitRoutePanel({
  model,
  lang,
  copy,
  entrySource = "inspect_file",
  fileVersion = 0,
  claimOnce,
}: {
  model: FitViewModel;
  lang: string;
  copy: FitFileViewerPageMessages;
  entrySource?: FitEntrySource;
  fileVersion?: number;
  claimOnce?: (key: string) => boolean;
}) {
  const r = copy.results;
  const track = useMemo(() => fitViewModelToRouteTerrainTrack(model), [model]);
  const hasRoute = Boolean(track && track.points.length >= 2);

  useEffect(() => {
    if (hasRoute) return;
    if (claimOnce && !claimOnce(`viz:${fileVersion}:route_3d`)) return;
    trackFitViewerEvent("tool_visualization_rendered", {
      lang,
      locale: lang,
      entry_source: entrySource,
      viz_type: "route_3d",
      renderer: "fallback",
      visualization_status: "unavailable",
      has_gps: false,
      has_elevation: false,
      point_count_bucket: "0",
    });
  }, [claimOnce, entrySource, fileVersion, hasRoute, lang]);

  const analytics = useMemo<RouteTerrainStudioAnalytics>(() => {
    const base = {
      lang,
      locale: lang,
      entry_source: entrySource,
    };
    return {
      onRouteRendered: ({
        renderer,
        status,
        terrainSource,
        pointCount,
        hasElevation,
      }) => {
        if (claimOnce && !claimOnce(`viz:${fileVersion}:route_3d`)) return;
        trackFitViewerEvent("tool_visualization_rendered", {
          ...base,
          viz_type: "route_3d",
          renderer,
          visualization_status: status,
          terrain_source: terrainSource,
          has_gps: true,
          has_elevation: hasElevation,
          point_count_bucket: bucketPointCount(pointCount),
        });
      },
      onElevationProfileRendered: ({ pointCount, hasElevationVariation }) => {
        if (claimOnce && !claimOnce(`viz:${fileVersion}:elevation_profile`)) {
          return;
        }
        trackFitViewerEvent("tool_visualization_rendered", {
          ...base,
          viz_type: "elevation_profile",
          renderer: "svg",
          visualization_status: "ready",
          has_elevation: hasElevationVariation,
          point_count_bucket: bucketPointCount(pointCount),
        });
      },
      onLockedHintShown: () => {
        trackFitViewerEvent("tool_visualization_interacted", {
          ...base,
          viz_type: "route_3d",
          renderer: "threejs",
          action: "locked_hint_shown",
          interaction_type: "locked_hint_shown",
        });
      },
      onLockToggled: (locked) => {
        trackFitViewerEvent("tool_visualization_interacted", {
          ...base,
          viz_type: "route_3d",
          renderer: "threejs",
          action: "lock_toggled",
          interaction_type: "lock_toggled",
          state: locked ? "locked" : "unlocked",
        });
      },
      onViewReset: (viewMode) => {
        trackFitViewerEvent("tool_visualization_interacted", {
          ...base,
          viz_type: "route_3d",
          renderer: "threejs",
          action: "view_reset",
          interaction_type: "view_reset",
          view_mode: viewMode,
        });
      },
      onViewModeToggled: (nextViewMode) => {
        trackFitViewerEvent("tool_visualization_interacted", {
          ...base,
          viz_type: "route_3d",
          renderer: "threejs",
          action: "view_mode_toggled",
          interaction_type: "view_mode_toggled",
          view_mode: nextViewMode,
        });
      },
      onCameraGesture: (viewMode) => {
        trackFitViewerEvent("tool_visualization_interacted", {
          ...base,
          viz_type: "route_3d",
          renderer: "threejs",
          action: "camera_gesture",
          interaction_type: "camera_gesture",
          view_mode: viewMode,
        });
      },
      onThemeChanged: (themeId) => {
        trackFitViewerEvent("tool_visualization_interacted", {
          ...base,
          viz_type: "route_3d",
          renderer: "threejs",
          action: "theme_changed",
          interaction_type: "theme_changed",
          theme_id: themeId,
        });
      },
      onColorModeChanged: (colorMode) => {
        trackFitViewerEvent("tool_visualization_interacted", {
          ...base,
          viz_type: "route_3d",
          renderer: "threejs",
          action: "color_mode_changed",
          interaction_type: "color_mode_changed",
          color_mode: colorMode,
        });
      },
      onReliefCommitted: (value) => {
        trackFitViewerEvent("tool_visualization_interacted", {
          ...base,
          viz_type: "route_3d",
          renderer: "threejs",
          action: "relief_adjusted",
          interaction_type: "relief_adjusted",
          relief_bucket: bucketReliefExaggeration(value),
        });
      },
      onSettingsSheetOpened: () => {
        trackFitViewerEvent("tool_visualization_interacted", {
          ...base,
          viz_type: "route_3d",
          renderer: "threejs",
          action: "settings_sheet_toggled",
          interaction_type: "settings_sheet_toggled",
          state: "opened",
        });
      },
      onProfileScrub: (modality) => {
        trackFitViewerEvent("tool_visualization_interacted", {
          ...base,
          viz_type: "elevation_profile",
          renderer: "svg",
          action: "profile_scrub",
          interaction_type: "profile_scrub",
          input_modality: modality,
        });
      },
      onPosterOpened: () => {
        trackFitViewerEvent("tool_visualization_interacted", {
          ...base,
          viz_type: "route_poster",
          renderer: "canvas",
          action: "poster_opened",
          interaction_type: "poster_opened",
        });
      },
      onPosterClosed: () => {
        trackFitViewerEvent("tool_visualization_interacted", {
          ...base,
          viz_type: "route_poster",
          renderer: "canvas",
          action: "poster_closed",
          interaction_type: "poster_closed",
        });
      },
      onPosterThemeChanged: (themeId) => {
        trackFitViewerEvent("tool_visualization_interacted", {
          ...base,
          viz_type: "route_poster",
          renderer: "canvas",
          action: "poster_theme_changed",
          interaction_type: "poster_theme_changed",
          theme_id: themeId,
        });
      },
      onPosterAspectChanged: (aspectRatio) => {
        trackFitViewerEvent("tool_visualization_interacted", {
          ...base,
          viz_type: "route_poster",
          renderer: "canvas",
          action: "poster_aspect_changed",
          interaction_type: "poster_aspect_changed",
          aspect_ratio: aspectRatio,
        });
      },
      onPosterPrivacyTrimCommitted: (meters) => {
        trackFitViewerEvent("tool_visualization_interacted", {
          ...base,
          viz_type: "route_poster",
          renderer: "canvas",
          action: "poster_privacy_trim_changed",
          interaction_type: "poster_privacy_trim_changed",
          privacy_trim_enabled: meters > 0,
          privacy_trim_bucket: bucketPrivacyTrimMeters(meters),
        });
      },
      onPosterExportStart: ({ themeId, aspectRatio, privacyTrimMeters }) => {
        trackFitViewerEvent("tool_started", {
          ...base,
          action: "export_poster",
          export_format: "png",
          export_scope: "route_poster",
          theme_id: themeId,
          aspect_ratio: aspectRatio,
          privacy_trim_enabled: privacyTrimMeters > 0,
          privacy_trim_bucket: bucketPrivacyTrimMeters(privacyTrimMeters),
        });
      },
      onPosterExportSuccess: ({
        themeId,
        aspectRatio,
        privacyTrimMeters,
        durationMs,
      }) => {
        trackFitViewerEvent("tool_exported", {
          ...base,
          action: "export_poster",
          export_format: "png",
          export_scope: "route_poster",
          theme_id: themeId,
          aspect_ratio: aspectRatio,
          privacy_trim_enabled: privacyTrimMeters > 0,
          privacy_trim_bucket: bucketPrivacyTrimMeters(privacyTrimMeters),
          duration_ms: durationMs,
          duration_bucket: bucketDurationMs(durationMs),
        });
      },
      onPosterExportFailure: ({
        themeId,
        aspectRatio,
        privacyTrimMeters,
        durationMs,
      }) => {
        trackFitViewerEvent("tool_failed", {
          ...base,
          action: "export_poster",
          stage: "export",
          export_format: "png",
          export_scope: "route_poster",
          theme_id: themeId,
          aspect_ratio: aspectRatio,
          privacy_trim_enabled: privacyTrimMeters > 0,
          privacy_trim_bucket: bucketPrivacyTrimMeters(privacyTrimMeters),
          error_code: "export_failed",
          error_category: "poster_export",
          duration_ms: durationMs,
          duration_bucket: bucketDurationMs(durationMs),
        });
      },
    };
  }, [claimOnce, entrySource, fileVersion, lang]);

  if (!track || track.points.length < 2) {
    return (
      <section className="grid min-h-80 place-items-center rounded-card bg-surface p-8 text-center">
        <div className="max-w-md">
          <MapIcon
            aria-hidden="true"
            className="mx-auto size-6 text-muted-foreground"
          />
          <h3 className="mt-3 text-subheading text-foreground">
            {r.mapUnavailable}
          </h3>
          <p className="mt-2 text-body leading-6 text-muted-foreground">
            {r.mapDescription}
          </p>
        </div>
      </section>
    );
  }

  return (
    <RouteTerrainStudio track={track} lang={lang} analytics={analytics} />
  );
}
