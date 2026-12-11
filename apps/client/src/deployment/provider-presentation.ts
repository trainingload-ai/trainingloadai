import {
  getThirdPartyProviderDisplayName,
  isThirdPartyProviderLogo,
} from "@/components/icons/third-party-provider-logo";

export const THIRD_PARTY_PROVIDER_BRANDS = {
  intervals_icu: {
    name: "Intervals.icu",
    favicon: "/logo/providers/intervals-icu.png",
  },
} as const satisfies Record<string, { name: string; favicon: string }>;

export const THIRD_PARTY_OAUTH_PROVIDERS = ["intervals_icu"] as const;
export const THIRD_PARTY_OAUTH_RESULT_PARAMS: Record<string, string> = {
  intervals_icu: "intervals_icu_oauth",
};
export const THIRD_PARTY_OAUTH_PENDING_STORAGE_KEYS: Record<string, string> =
  {};

export function getThirdPartyProviderName(providerId: string) {
  const normalized = providerId
    .trim()
    .toLowerCase()
    .replace(/[\s.-]+/g, "_");
  const deploymentBrand = (
    THIRD_PARTY_PROVIDER_BRANDS as Record<string, { name: string }>
  )[normalized];
  if (deploymentBrand) return deploymentBrand.name;
  return getThirdPartyProviderDisplayName(normalized) ?? undefined;
}

export function getThirdPartyProviderLogoFrameClassName(
  providerId: string,
  connected: boolean,
  layout: "grid" | "row",
) {
  if (isThirdPartyProviderLogo(providerId)) {
    return layout === "row"
      ? "size-10 rounded-control-lg bg-transparent p-0"
      : "size-9 rounded-control-lg bg-transparent p-0";
  }
  return `${layout === "row" ? "size-10" : "size-9"} px-0 ${
    connected ? "bg-card shadow-card" : "bg-muted"
  }`;
}

export function getThirdPartyProviderLogoSizeClassName(
  providerId: string,
  _layout: "grid" | "row",
) {
  if (isThirdPartyProviderLogo(providerId)) {
    return "size-full";
  }
  return "size-5";
}

export function getThirdPartyProviderIconClassName(
  providerId: string,
  connected: boolean,
) {
  if (isThirdPartyProviderLogo(providerId)) {
    return "";
  }
  return connected
    ? "text-foreground"
    : "text-neutral-400 dark:text-neutral-500";
}
