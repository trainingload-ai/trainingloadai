import { Injectable } from '@nestjs/common';
import type {
  AgentCapabilityContext,
  AgentCapabilityDefinition,
} from './capability.types';

export type CapabilityPolicyDecision =
  | { allowed: true }
  | {
      allowed: false;
      code: 'DISABLED' | 'INSUFFICIENT_SCOPE' | 'ENTITLEMENT_REQUIRED';
      missingScopes?: string[];
      missingEntitlements?: string[];
    };

export function scopeOptions(definition: AgentCapabilityDefinition) {
  const required = [...definition.requiredScopes];
  return definition.anyOfScopes?.length
    ? definition.anyOfScopes.map((s) => [...required, s])
    : [required];
}

export function missingReadScopes(
  definition: AgentCapabilityDefinition,
  granted: readonly string[],
  input: Record<string, unknown> = {},
) {
  const requested = definition.inputScopes?.(input, granted) ?? [];
  const missing = [...definition.requiredScopes, ...requested].filter(
    (s) => !granted.includes(s),
  );
  const alternatives = definition.anyOfScopes;
  // Offer a single minimal upgrade. An explicitly selected kind takes precedence.
  if (
    alternatives?.length &&
    !alternatives.some((s) => granted.includes(s) || requested.includes(s))
  )
    missing.push(alternatives[0]);
  return [...new Set(missing)];
}

@Injectable()
export class CapabilityPolicyService {
  canAdvertise(
    definition: AgentCapabilityDefinition,
    context: AgentCapabilityContext,
  ) {
    return this.evaluate(definition, context).allowed;
  }

  evaluate(
    definition: AgentCapabilityDefinition,
    context: AgentCapabilityContext,
    input: Record<string, unknown> = {},
  ): CapabilityPolicyDecision {
    if (!this.featureEnabled(definition, context)) {
      return { allowed: false, code: 'DISABLED' };
    }

    const missingScopes = missingReadScopes(definition, context.scopes, input);
    if (missingScopes.length) {
      return { allowed: false, code: 'INSUFFICIENT_SCOPE', missingScopes };
    }

    const grantedEntitlements = new Set(context.entitlements ?? []);
    const missingEntitlements = (definition.requiredEntitlements ?? []).filter(
      (entitlement) => !grantedEntitlements.has(entitlement),
    );
    if (missingEntitlements.length) {
      return {
        allowed: false,
        code: 'ENTITLEMENT_REQUIRED',
        missingEntitlements,
      };
    }

    return { allowed: true };
  }

  featureEnabled(
    definition: Pick<
      AgentCapabilityDefinition,
      'name' | 'enabledByDefault' | 'extendedOnly'
    >,
    context: Pick<
      AgentCapabilityContext,
      'userId' | 'clientId' | 'tokenId' | 'credentialVersion' | 'extendedCatalog'
    >,
  ) {
    if (
      (definition.name === 'apply_memory_change' ||
        definition.name === 'propose_memory_change' ||
        definition.name === 'apply_calendar_change' ||
        definition.name === 'propose_calendar_change' ||
        definition.name === 'apply_delivery' ||
        definition.name === 'propose_delivery') &&
      (!context.tokenId || !context.credentialVersion)
    )
      return false;
    if (process.env.MCP_ENABLED === 'false') return false;
    if (definition.enabledByDefault === false) return false;
    if (this.csv('MCP_DISABLED_TOOLS').has(definition.name)) return false;
    if (this.csv('MCP_BLOCKED_USER_IDS').has(context.userId)) return false;

    const allowedClients = this.csv('MCP_ALLOWED_CLIENT_IDS');
    return (
      allowedClients.size === 0 ||
      (context.clientId != null && allowedClients.has(context.clientId))
    );
  }

  private csv(name: string) {
    return new Set(
      String(process.env[name] ?? '')
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean),
    );
  }
}
