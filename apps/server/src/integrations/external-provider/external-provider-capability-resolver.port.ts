import type {
  ThirdPartyCapabilities,
  ThirdPartyProviderId,
} from '@shared/third-party-integration';

export const EXTERNAL_PROVIDER_CAPABILITY_RESOLVER = Symbol(
  'EXTERNAL_PROVIDER_CAPABILITY_RESOLVER',
);

/**
 * Managed deployments can implement this port to resolve deployment-level
 * product capabilities (e.g. Garmin Connect OAuth / Training API enablement)
 * and connection-level effective capabilities after OAuth permissions/region.
 */
export interface ExternalIntegrationPort {
  resolveProductCapabilities?(args: {
    provider: ThirdPartyProviderId;
    productCapabilities: ThirdPartyCapabilities;
  }): ThirdPartyCapabilities;

  resolve(args: {
    provider: ThirdPartyProviderId;
    connection: { metadata?: unknown; region?: string | null } | null;
    productCapabilities: ThirdPartyCapabilities;
  }): ThirdPartyCapabilities;
}

export type ExternalProviderCapabilityResolver = ExternalIntegrationPort;
