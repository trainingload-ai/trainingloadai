import Image from "next/image";
import { cn } from "@/lib/utils";
import { THIRD_PARTY_PROVIDER_BRANDS } from "@deployment/provider-presentation";
import {
  getThirdPartyProviderDisplayName,
  isThirdPartyProviderLogo,
  ThirdPartyProviderLogo,
  type ThirdPartyProviderLogoSize,
} from "@/components/icons/third-party-provider-logo";

export { THIRD_PARTY_PROVIDER_BRANDS };

export type ThirdPartyProviderBrand =
  | keyof typeof THIRD_PARTY_PROVIDER_BRANDS
  | "strava"
  | "polar"
  | "wahoo"
  | "suunto"
  | "intervals_icu"
  | "coros"
  | "garmin"
  | "apple_health"
  | "liftosaur";

export function isThirdPartyProviderBrand(
  provider: string,
): provider is ThirdPartyProviderBrand {
  return (
    provider in THIRD_PARTY_PROVIDER_BRANDS ||
    isThirdPartyProviderLogo(provider)
  );
}

export function thirdPartyProviderName(provider: ThirdPartyProviderBrand) {
  const known = (
    THIRD_PARTY_PROVIDER_BRANDS as Record<string, { name: string }>
  )[provider];
  if (known) return known.name;
  return getThirdPartyProviderDisplayName(provider) ?? provider;
}

export function ProviderFavicon({
  provider,
  className,
  size = "sm",
  muted = false,
}: {
  provider: ThirdPartyProviderBrand;
  className?: string;
  size?: ThirdPartyProviderLogoSize;
  muted?: boolean;
}) {
  if (isThirdPartyProviderLogo(provider)) {
    return (
      <ThirdPartyProviderLogo
        provider={provider}
        size={size}
        muted={muted}
        className={className}
      />
    );
  }

  const brand = (
    THIRD_PARTY_PROVIDER_BRANDS as Record<
      string,
      { name: string; favicon: string }
    >
  )[provider];
  if (!brand) return null;

  return (
    <Image
      src={brand.favicon}
      alt=""
      width={16}
      height={16}
      unoptimized
      aria-hidden
      className={cn("block shrink-0 object-contain", className)}
    />
  );
}
