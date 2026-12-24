import { apiFetch } from "@/lib/api";
import type { V2HomeWeatherContext } from "@/api/v2-home";
import type {
  TodaySuggestionAccessState,
  TodaySuggestionInteractionInput,
  TodaySuggestionOpenResponse,
  TodaySuggestionPayloadV3,
  TodaySuggestionProactiveSignal,
  TodaySuggestionRefreshState,
  TodaySuggestionReminderResult,
  TodaySuggestionResponseV3,
  TodaySuggestionTriggerReason,
  TodaySuggestionWorkoutExecutionResult,
} from "@shared/ai-today-suggestion-contract";

export type {
  TodaySuggestionAccessState,
  TodaySuggestionOpenResponse,
  TodaySuggestionPayloadV3,
  TodaySuggestionProactiveSignal,
  TodaySuggestionRefreshState,
  TodaySuggestionResponseV3,
  TodaySuggestionTriggerReason,
};

export type AiTodaySuggestionWorkoutContext = {
  workoutId?: string;
  title: string;
  sport: string | null;
  duration: string | null;
  status: string;
  focus: string | null;
  expectedLoad?: number | null;
  linkedActivityCount?: number;
};

export type AiTodaySuggestionContext = {
  locale: string;
  date: string;
  weekday: string;
  timezone: string | null;
  factHash?: string;
  contextId?: string | null;
  dayCompletionState?: string;
  activePlan: {
    title: string;
    goal: string | null;
    planningMode?: "FIXED" | "ROLLING";
    periodWeeks: number | null;
    generatedThrough?: string | null;
    currentWeekIndex: number | null;
  } | null;
  todayWorkouts: AiTodaySuggestionWorkoutContext[];
  tomorrowWorkouts?: AiTodaySuggestionWorkoutContext[];
  load: {
    currentWeekLoad: number | null;
    previousWeekLoad: number | null;
    loadDrift: number | null;
    ctl: number | null;
    atl: number | null;
    tsb: number | null;
  };
  recentActivity: {
    title: string | null;
    sportType: string | null;
    startTime: string | null;
    durationMinutes: number | null;
    distanceKm: number | null;
    load: number | null;
    status?: string | null;
    linkedPlanWorkout?: {
      planId: string;
      workoutId: string;
      source: string;
      role: string;
    } | null;
  } | null;
  linkedActivities?: unknown[];
  unlinkedActivities?: unknown[];
  weather: V2HomeWeatherContext;
};

export type AiTodaySuggestionResponse = TodaySuggestionResponseV3;

export type TodaySuggestionLocation = {
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  capturedAt: string;
};

export type UserLocationContextSyncResponse = {
  ok: true;
  status: "UPDATED" | "THROTTLED" | "IGNORED" | "CONSENT_REQUIRED";
  observedAt: string | null;
};

function roundCoarseCoordinate(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

export async function readAuthorizedWeatherLocation(): Promise<TodaySuggestionLocation | null> {
  if (process.env.NEXT_PUBLIC_AI_TODAY_WEATHER_ENABLED !== "true") return null;
  if (
    typeof navigator === "undefined" ||
    !navigator.geolocation ||
    !navigator.permissions
  ) {
    return null;
  }
  try {
    const permission = await navigator.permissions.query({
      name: "geolocation",
    });
    if (permission.state !== "granted") return null;
    const position = await new Promise<GeolocationPosition | null>(
      (resolve) => {
        navigator.geolocation.getCurrentPosition(
          (value) => resolve(value),
          () => resolve(null),
          {
            enableHighAccuracy: false,
            maximumAge: 15 * 60_000,
            timeout: 2_000,
          },
        );
      },
    );
    if (!position) return null;
    return {
      latitude: roundCoarseCoordinate(position.coords.latitude),
      longitude: roundCoarseCoordinate(position.coords.longitude),
      accuracyMeters: Math.max(0, position.coords.accuracy),
      capturedAt: new Date(position.timestamp).toISOString(),
    };
  } catch {
    return null;
  }
}

export async function syncUserLocationContext(
  location: TodaySuggestionLocation,
  signal?: AbortSignal,
): Promise<UserLocationContextSyncResponse | undefined> {
  return apiFetch<UserLocationContextSyncResponse>("/users/location-context", {
    method: "PUT",
    body: JSON.stringify({
      latitude: roundCoarseCoordinate(location.latitude),
      longitude: roundCoarseCoordinate(location.longitude),
      capturedAt: location.capturedAt,
      ...(typeof location.accuracyMeters === "number"
        ? { accuracyMeters: Math.max(0, location.accuracyMeters) }
        : {}),
    }),
    suppressErrorToast: true,
    ...(signal ? { signal } : {}),
  });
}

export async function getAiTodaySuggestion(
  locale?: string,
  timezone?: string,
  location?: TodaySuggestionLocation | null,
  signal?: AbortSignal,
) {
  return apiFetch<AiTodaySuggestionResponse>("/ai/today-suggestion", {
    method: "POST",
    body: JSON.stringify({
      contractVersion: 3,
      ...(locale?.trim() ? { locale: locale.trim() } : {}),
      ...(timezone?.trim() ? { timezone: timezone.trim() } : {}),
      ...(location ? { location } : {}),
    }),
    ...(signal ? { signal } : {}),
  });
}

export function openTodaySuggestion(generationToken: string) {
  return apiFetch<TodaySuggestionOpenResponse>("/ai/today-suggestion/open", {
    method: "POST",
    body: JSON.stringify({ generationToken }),
    suppressErrorToast: true,
  });
}

export function recordTodaySuggestionInteraction(
  generationToken: string,
  input: TodaySuggestionInteractionInput,
) {
  return apiFetch(
    `/ai/today-suggestion/${encodeURIComponent(generationToken)}/interactions`,
    {
      method: "POST",
      body: JSON.stringify(input),
      suppressErrorToast: true,
    },
  );
}

export function createTodaySuggestionWorkout(generationToken: string) {
  return apiFetch<TodaySuggestionWorkoutExecutionResult>(
    `/ai/today-suggestion/${encodeURIComponent(generationToken)}/workout`,
    { method: "POST", suppressErrorToast: true },
  );
}

export function scheduleTodaySuggestionReminder(
  generationToken: string,
  remindAt: string,
) {
  return apiFetch<TodaySuggestionReminderResult>(
    `/ai/today-suggestion/${encodeURIComponent(generationToken)}/reminder`,
    { method: "POST", body: JSON.stringify({ remindAt }) },
  );
}

export function cancelTodaySuggestionReminder(generationToken: string) {
  return apiFetch<{ cancelled: boolean }>(
    `/ai/today-suggestion/${encodeURIComponent(generationToken)}/reminder`,
    { method: "DELETE" },
  );
}

export type TodaySuggestionServerContext = {
  kind: "today_suggestion_context";
  version: 2;
  suggestionId: string;
  date: string;
  headline: string;
  summary: string;
  currentFacts: Record<string, unknown>;
  guidanceStatus: string;
  instruction: string;
};
export type TodaySuggestionContextResolution = {
  status: "CURRENT" | "UPDATED" | "UNAVAILABLE";
  sessionId: string | null;
  resumeExisting?: boolean;
  context: TodaySuggestionServerContext | null;
};
export function resolveTodaySuggestionContext(suggestionId: string) {
  return apiFetch<TodaySuggestionContextResolution>(
    `/ai/today-suggestion/${encodeURIComponent(suggestionId)}/context`,
    { method: "POST" },
  );
}
