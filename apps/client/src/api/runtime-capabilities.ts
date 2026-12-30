import { useSyncExternalStore } from "react";
import * as ReactQuery from "@tanstack/react-query";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import { isSelfHostModeEnabled } from "@/lib/self-host-env";
import {
  isAiDataConsentRequired,
  type RuntimeCapabilityName,
  type RuntimeCapabilitySnapshot,
  type RuntimeMapConfiguration,
} from "./runtime-capabilities-shared";

export {
  isAiDataConsentRequired,
  isSelfHostRuntime,
  runtimeCapabilityAvailable,
  type RuntimeCapability,
  type RuntimeCapabilityName,
  type RuntimeCapabilitySnapshot,
  type RuntimeCapabilityState,
  type RuntimeMapConfiguration,
  type RuntimeMapProvider,
} from "./runtime-capabilities-shared";

const subscribeNoop = () => () => {};

/**
 * Reads whether Cloud AI data consent applies from the nearest QueryClient
 * runtime capabilities snapshot, falling back safely to environment / Desktop
 * runtime detection when no QueryClient is mounted.
 */
export function useIsAiDataConsentRequired(): boolean {
  let queryClient: ReactQuery.QueryClient | undefined;
  try {
    queryClient = ReactQuery.useQueryClient();
  } catch {
    queryClient = undefined;
  }
  const cache =
    typeof queryClient?.getQueryCache === "function"
      ? queryClient.getQueryCache()
      : undefined;
  const subscribe =
    typeof cache?.subscribe === "function"
      ? (listener: () => void) => cache.subscribe(listener)
      : subscribeNoop;
  const getSnapshot = () =>
    isAiDataConsentRequired(
      typeof queryClient?.getQueryData === "function"
        ? queryClient.getQueryData<RuntimeCapabilitySnapshot>([
            "runtime-capabilities",
          ])
        : undefined,
    );
  const getServerSnapshot = () =>
    !isSelfHostModeEnabled(process.env.NEXT_PUBLIC_SELF_HOST_MODE);
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

export function useRuntimeCapabilities() {
  return useQuery({
    queryKey: ["runtime-capabilities"],
    queryFn: () =>
      apiFetch<RuntimeCapabilitySnapshot>("/api/runtime/capabilities", {
        cache: "no-store",
        suppressErrorToast: true,
        responseFormat: "raw-json",
      }),
    staleTime: 30 * 60_000,
    gcTime: 60 * 60_000,
    retry: false,
    meta: { errorSurface: "silent" },
  });
}

export function useRuntimeCapability(name: RuntimeCapabilityName) {
  return useRuntimeCapabilities().data?.capabilities[name];
}

const routeOnlyMap: RuntimeMapConfiguration = {
  provider: "none",
  styleUrl: null,
  tileUrl: null,
  attribution: null,
  maxZoom: 18,
  publicToken: null,
  tilePolicy: { browserOnly: false, bulkDownloadAllowed: false },
};

export function useRuntimeMapConfiguration(): {
  config: RuntimeMapConfiguration | undefined;
  isLoading: boolean;
} {
  const query = useRuntimeCapabilities();
  if (query.data) {
    const maps = query.data.capabilities.maps;
    return {
      config: maps.state === "enabled" ? query.data.map : routeOnlyMap,
      isLoading: false,
    };
  }
  if (query.isError || (query.isSuccess && !query.data)) {
    const legacyToken = process.env.NEXT_PUBLIC_MAPBOX_TOKEN?.trim() || null;
    return {
      config: legacyToken
        ? {
            ...routeOnlyMap,
            provider: "mapbox",
            publicToken: legacyToken,
          }
        : routeOnlyMap,
      isLoading: false,
    };
  }
  return { config: undefined, isLoading: true };
}
