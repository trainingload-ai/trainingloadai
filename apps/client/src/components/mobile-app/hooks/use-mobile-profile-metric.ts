import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import type { SportType } from "@/api/activities";
import {
  replaceUserBodyMetrics,
  replaceUserFitnessMetricManualHistory,
  type BodyMetricType,
  type UserFitnessMetricType,
  type UserProfile,
} from "@/api/settings";
import { invalidateUserMetricCaches } from "@/lib/query-invalidation";
import { resolveLocalTodayDateKey } from "@/lib/linked-workout-metrics";

const bodyMetrics: Partial<Record<keyof UserProfile, BodyMetricType>> = {
  weight: "WEIGHT",
  height: "HEIGHT",
  birthDate: "BIRTHDAY",
  gender: "GENDER",
};

export const fitnessMetrics: Partial<Record<keyof UserProfile, UserFitnessMetricType>> = {
  maxHeartRate: "MAX_HR",
  restingHeartRate: "RESTING_HR",
  lthr: "LTHR",
  ftp: "FTP",
  cp: "CP",
  wPrime: "W_PRIME",
  Pmax: "P_MAX",
  cs: "CS",
  tp: "TP",
};

export function isProfileMetric(key: keyof UserProfile) {
  return Boolean(bodyMetrics[key] || fitnessMetrics[key]);
}

export function useMobileProfileMetric(sport: SportType, timezone?: string) {
  const client = useQueryClient();
  const t = useTranslations("UserProfile");
  return useMutation({
    mutationFn: async ({ key, value }: { key: keyof UserProfile; value: string }) => {
      const body = bodyMetrics[key];
      const fitness = fitnessMetrics[key];
      const metrics = [{ effectiveDate: resolveLocalTodayDateKey(timezone), value }];
      const options = { preserveOtherDates: true };
      const saved = body
        ? await replaceUserBodyMetrics(body, metrics, options)
        : fitness &&
          (await replaceUserFitnessMetricManualHistory(fitness, metrics, sport, options));
      if (saved !== true) throw new Error(t("updateError"));
      return body;
    },
    onSuccess: async (body) => {
      await invalidateUserMetricCaches(client, body);
      toast.success(t("updateSuccess"));
    },
    onError: (error) => toast.error(error.message || t("updateError")),
  });
}
