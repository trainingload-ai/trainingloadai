import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  getAllUserZones,
  updateUserZone,
  resetUserZone,
  ZoneSetting,
  type UserZoneSetting,
  type ZoneBenchmark,
} from "../api/settings";
import { queryKeys, USER_ZONES_QUERY_KEY } from "@/lib/query-keys";

export { USER_ZONES_QUERY_KEY };

/**
 * Resolves the effective user zone setting for a sport + zoneType.
 * For HEART_RATE zones, falls back to the general ("UNKNOWN") setting when no
 * sport-specific override exists.
 */
export function resolveUserZoneSetting(
  allZones: readonly UserZoneSetting[] | undefined,
  sportType: string,
  zoneType: string,
): UserZoneSetting | undefined {
  if (!allZones?.length) return undefined;
  const normalizedSport = sportType.toUpperCase();
  const normalizedZone = zoneType.toUpperCase();
  const exact = allZones.find(
    (z) =>
      z.sportType?.toUpperCase() === normalizedSport &&
      z.zoneType?.toUpperCase() === normalizedZone,
  );
  if (exact) return exact;
  if (normalizedZone === "HEART_RATE" && normalizedSport !== "UNKNOWN") {
    return allZones.find(
      (z) =>
        z.sportType?.toUpperCase() === "UNKNOWN" &&
        z.zoneType?.toUpperCase() === "HEART_RATE",
    );
  }
  return undefined;
}

const USER_ZONES_STALE_TIME_MS = 10 * 60_000;
const USER_ZONES_GC_TIME_MS = 30 * 60_000;

export function useUserZones(enabled = true) {
  return useQuery({
    queryKey: USER_ZONES_QUERY_KEY,
    queryFn: () => getAllUserZones(),
    staleTime: USER_ZONES_STALE_TIME_MS,
    gcTime: USER_ZONES_GC_TIME_MS,
    enabled,
  });
}

export function useUserZone(sportType: string, zoneType: string) {
  return useQuery({
    queryKey: USER_ZONES_QUERY_KEY,
    queryFn: () => getAllUserZones(),
    staleTime: USER_ZONES_STALE_TIME_MS,
    gcTime: USER_ZONES_GC_TIME_MS,
    select: (data) =>
      data?.find((z) => z.sportType === sportType && z.zoneType === zoneType),
  });
}

export function useResolvedUserZone(sportType: string, zoneType: string) {
  return useQuery({
    queryKey: USER_ZONES_QUERY_KEY,
    queryFn: () => getAllUserZones(),
    staleTime: USER_ZONES_STALE_TIME_MS,
    gcTime: USER_ZONES_GC_TIME_MS,
    select: (data) => resolveUserZoneSetting(data, sportType, zoneType),
  });
}

export function useUpdateUserZone() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      sportType,
      zoneType,
      benchmark,
      zones,
    }: {
      sportType: string;
      zoneType: string;
      benchmark: ZoneBenchmark;
      zones: ZoneSetting[];
    }) => updateUserZone(sportType, zoneType, benchmark, zones),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: USER_ZONES_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: queryKeys.heartRate.zonesRoot() });
      queryClient.invalidateQueries({ queryKey: queryKeys.power.zonesRoot() });
      queryClient.invalidateQueries({ queryKey: queryKeys.pace.zonesRoot() });
    },
  });
}

export function useResetUserZone() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      sportType,
      zoneType,
    }: {
      sportType: string;
      zoneType: string;
    }) => resetUserZone(sportType, zoneType),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: USER_ZONES_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: queryKeys.heartRate.zonesRoot() });
      queryClient.invalidateQueries({ queryKey: queryKeys.power.zonesRoot() });
      queryClient.invalidateQueries({ queryKey: queryKeys.pace.zonesRoot() });
    },
  });
}
