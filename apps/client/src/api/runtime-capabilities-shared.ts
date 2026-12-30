import { getDesktopRuntime } from "@/lib/runtime-environment";
import { isSelfHostModeEnabled } from "@/lib/self-host-env";

export type RuntimeCapabilityName =
  | "database"
  | "storage"
  | "authentication"
  | "maps"
  | "elevation"
  | "mail"
  | "ai"
  | "billing"
  | "telemetry"
  | "weather"
  | "third-party-sync"
  | "intervals-icu-api-key"
  | "garmin-personal-api-key"
  | "coros-mcp"
  | "agent-api"
  | "public-demo";

export type RuntimeCapabilityState =
  | "enabled"
  | "disabled"
  | "not_configured"
  | "misconfigured";

export type RuntimeCapability = {
  name: RuntimeCapabilityName;
  required: boolean;
  state: RuntimeCapabilityState;
  provider: string;
  code: string;
  issues: string[];
};

export type RuntimeMapProvider =
  | "none"
  | "openfreemap"
  | "osm-raster"
  | "custom-raster"
  | "custom-style"
  | "local"
  | "mapbox"
  | "invalid";

export type RuntimeMapConfiguration = {
  provider: RuntimeMapProvider;
  styleUrl: string | null;
  tileUrl: string | null;
  attribution: string | null;
  maxZoom: number;
  publicToken: string | null;
  tilePolicy: {
    browserOnly: boolean;
    bulkDownloadAllowed: false;
  };
};

export type RuntimeCapabilitySnapshot = {
  schemaVersion: 1;
  deployment: "self-host" | "managed";
  edition?: "self-host" | "cloud";
  accountMode?: "single-owner" | "multi-user";
  singleOwner?: boolean;
  aiDataConsentRequired?: boolean;
  apiVersion?: 1;
  version?: string;
  mode: "core-local" | "connected" | "extended" | "managed" | "invalid";
  ready: boolean;
  startupErrors: string[];
  startupWarnings: string[];
  map: RuntimeMapConfiguration;
  authenticationMethods: {
    emailPassword: boolean;
    registration: {
      enabled: boolean;
      requiresEmailVerification: boolean;
    };
    emailVerification: boolean;
    passwordReset: boolean;
    social: Record<string, boolean>;
  };
  capabilities: Record<RuntimeCapabilityName, RuntimeCapability>;
};

export function isSelfHostRuntime(
  capabilities?: Pick<
    RuntimeCapabilitySnapshot,
    "deployment" | "aiDataConsentRequired"
  > | null,
): boolean {
  if (capabilities?.aiDataConsentRequired === false) return true;
  if (capabilities?.deployment === "self-host") return true;
  if (
    capabilities?.deployment === "managed" ||
    capabilities?.aiDataConsentRequired === true
  ) {
    return false;
  }
  return (
    isSelfHostModeEnabled(process.env.NEXT_PUBLIC_SELF_HOST_MODE) ||
    Boolean(getDesktopRuntime())
  );
}

export function isAiDataConsentRequired(
  capabilities?: Pick<
    RuntimeCapabilitySnapshot,
    "deployment" | "aiDataConsentRequired"
  > | null,
): boolean {
  return !isSelfHostRuntime(capabilities);
}

export function runtimeCapabilityAvailable(
  capability: RuntimeCapability | undefined,
): boolean {
  if (capability) return capability.state === "enabled";
  // Released self-host clients fail closed while the capability registry is
  // loading. Managed clients retain compatibility with older API servers.
  return !isSelfHostModeEnabled(process.env.NEXT_PUBLIC_SELF_HOST_MODE);
}
