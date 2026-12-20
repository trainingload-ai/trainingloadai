import { Injectable } from '@nestjs/common';
import { CapabilityCatalogService } from './capability-catalog.service';
import { CapabilityExecutorService } from './capability-executor.service';
import type {
  AgentCapabilityCallResult,
  AgentCapabilityContext,
} from './capability.types';

/**
 * Backward-compatible facade for callers that used the original registry.
 * Catalog and execution policy now evolve independently behind this boundary.
 */
@Injectable()
export class CapabilityRegistryService {
  constructor(
    private readonly catalog: CapabilityCatalogService,
    private readonly executor: CapabilityExecutorService,
  ) {}

  listTools(context?: AgentCapabilityContext) {
    return this.catalog.listTools(
      context ?? {
        userId: 'contract-snapshot',
        clientId: null,
        scopes: this.catalog
          .definitions()
          .flatMap((definition) => [
            ...definition.requiredScopes,
            ...(definition.anyOfScopes ?? []),
          ]),
        authChallenge: () => '',
      },
    );
  }

  call(
    name: string,
    input: Record<string, unknown> | undefined,
    context: AgentCapabilityContext,
  ): Promise<AgentCapabilityCallResult> {
    return this.executor.call(name, input, context);
  }
}
