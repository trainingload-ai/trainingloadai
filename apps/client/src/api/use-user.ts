import { apiFetch } from "@/lib/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import type {
  CompleteOnboardingRequest,
  CompleteOnboardingResponse,
} from "@shared/onboarding-contract";

export type ChangeNewUserStatusResponse = CompleteOnboardingResponse & {
  [deploymentField: string]: unknown;
};

export const getIsNewUser = async () => {
  const url = "/users/is-new-user";
  const result = await apiFetch<boolean>(url);
  if (typeof result !== "boolean") {
    throw new Error("INVALID_IS_NEW_USER_RESPONSE");
  }
  return result;
};

const fetchChangeIsNewUser = async (
  isNewUser: boolean,
  payload?: Omit<CompleteOnboardingRequest, "isNewUser">,
) => {
  const url = "/users/set-new-user-status";
  return apiFetch<ChangeNewUserStatusResponse>(url, {
    method: "POST",
    body: JSON.stringify({
      isNewUser,
      ...(payload?.onboardingSourceMode
        ? { onboardingSourceMode: payload.onboardingSourceMode }
        : {}),
      ...(payload?.goalContext ? { goalContext: payload.goalContext } : {}),
    }),
  });
};

export const useIsNewUser = (enabled = true) => {
  return useQuery({
    queryKey: queryKeys.user.isNewUser(),
    queryFn: () => getIsNewUser(),
    staleTime: 10 * 60_000,
    gcTime: 30 * 60_000,
    enabled,
  });
};

export const useChangeIsNewUser = (isNewUser: boolean) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: ["changeIsNewUser"],
    mutationFn: (payload?: Omit<CompleteOnboardingRequest, "isNewUser">) =>
      fetchChangeIsNewUser(isNewUser, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.user.isNewUser() });
      queryClient.invalidateQueries({ queryKey: queryKeys.home.v2() });
      queryClient.invalidateQueries({
        queryKey: ["athlete-memory", "document"],
      });
    },
  });
};
