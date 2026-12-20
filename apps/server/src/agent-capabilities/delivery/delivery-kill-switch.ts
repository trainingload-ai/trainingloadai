import { Injectable } from '@nestjs/common';
import type {
  DeliveryKillSwitchPort,
  DeliveryKillSwitchResult,
} from '../ports/agent-capabilities-extensions.port';

export type { DeliveryKillSwitchResult };

function parseCsvSet(raw: string | undefined): Set<string> {
  return new Set(
    String(raw ?? '')
      .split(',')
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function getPausedDeliveryProviders(
  env: NodeJS.ProcessEnv = process.env,
): Set<string> {
  return parseCsvSet(env.MCP_DELIVERY_PAUSED_PROVIDERS);
}

export function isDeliveryProviderPaused(
  provider: string,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const normalized = String(provider ?? '').trim().toLowerCase();
  if (!normalized) return false;
  return getPausedDeliveryProviders(env).has(normalized);
}

export function isMcpDeliveryGloballyPaused(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (env.MCP_ENABLED === 'false') return true;
  const disabled = parseCsvSet(env.MCP_DISABLED_TOOLS);
  if (disabled.has('apply_delivery') || disabled.has('propose_delivery')) {
    return true;
  }
  return false;
}

export function evaluateDeliveryKillSwitch(
  provider: string,
  env: NodeJS.ProcessEnv = process.env,
): DeliveryKillSwitchResult {
  if (isMcpDeliveryGloballyPaused(env)) {
    return {
      paused: true,
      code: 'DELIVERY_PAUSED',
      message:
        'Outbound MCP delivery is paused by operational kill-switch. Confirmed records are preserved for reconciliation and read-only access remains available.',
    };
  }
  if (isDeliveryProviderPaused(provider, env)) {
    return {
      paused: true,
      code: 'PROVIDER_PAUSED',
      message: `Outbound delivery for provider "${provider}" is temporarily paused. Confirmed records are preserved for reconciliation and other providers remain unaffected.`,
    };
  }
  return { paused: false };
}

@Injectable()
export class DefaultDeliveryKillSwitchService implements DeliveryKillSwitchPort {
  isDeliveryProviderPaused(provider: string): boolean {
    return isDeliveryProviderPaused(provider);
  }

  isMcpDeliveryGloballyPaused(): boolean {
    return isMcpDeliveryGloballyPaused();
  }

  evaluateDeliveryKillSwitch(provider: string): DeliveryKillSwitchResult {
    return evaluateDeliveryKillSwitch(provider);
  }
}
