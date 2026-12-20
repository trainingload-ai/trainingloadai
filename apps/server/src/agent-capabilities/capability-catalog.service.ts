import { WorkoutPreviewService } from './preview/workout-preview.service';
import { TrainingAnalysisService } from './analysis/training-analysis.service';
import { TrainingContextService } from './context/training-context.service';
import { AgentUpdatesQueryService } from './updates/agent-updates-query.service';
import { PlanQueryService } from '@/api/plan/application/plan-query.service';
import { IntegrationCapabilityProvider } from './providers/integration-capability.provider';
import { AthleteMemoryCapabilityProvider } from './providers/athlete-memory-capability.provider';
import { MemoryChangesService } from './changes/memory-changes.service';
import { CalendarChangesService } from './changes/calendar-changes.service';
import { DeliveryChangesService } from './changes/delivery-changes.service';
import { DeliveryExecutionService } from './changes/delivery-execution.service';
import { launchCapabilities } from './launch-capabilities';
import { Injectable, Optional } from '@nestjs/common';
import { z } from 'zod';
import {
  CapabilityPolicyService,
  scopeOptions,
} from './capability-policy.service';
import { MCP_CAPABILITY_SCHEMA_VERSION } from './mcp-catalog-version';
import type {
  AgentCapabilityAnnotations,
  AgentCapabilityContext,
  AgentCapabilityDefinition,
  AgentCapabilityTool,
} from './capability.types';

const DEFAULT_ANNOTATIONS: AgentCapabilityAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

@Injectable()
export class CapabilityCatalogService {
  private readonly byName: ReadonlyMap<string, AgentCapabilityDefinition>;

  constructor(
    private readonly policy: CapabilityPolicyService,
    memory?: AthleteMemoryCapabilityProvider,
    integrations?: IntegrationCapabilityProvider,
    plans?: PlanQueryService,
    @Optional() reads?: TrainingContextService,
    @Optional() preview?: WorkoutPreviewService,
    @Optional() changes?: MemoryChangesService,
    @Optional() calendarChanges?: CalendarChangesService,
    @Optional() deliveryChanges?: DeliveryChangesService,
    @Optional() deliveryExecution?: DeliveryExecutionService,
    @Optional() analysis?: TrainingAnalysisService,
    @Optional() updates?: AgentUpdatesQueryService,
  ) {
    this.byName = new Map(
      launchCapabilities(
        memory,
        integrations,
        plans,
        reads,
        preview,
        changes,
        calendarChanges,
        deliveryChanges,
        deliveryExecution,
        analysis,
        updates,
      ).map((d) => [d.name, d]),
    );
  }

  get(name: string) {
    return this.byName.get(name);
  }

  definitions() {
    return [...this.byName.values()];
  }

  listTools(context: AgentCapabilityContext): AgentCapabilityTool[] {
    return this.definitions()
      .filter((definition) => this.policy.canAdvertise(definition, context))
      .map((definition) => this.toTool(definition));
  }

  toTool(definition: AgentCapabilityDefinition): AgentCapabilityTool {
    const securitySchemes = scopeOptions(definition).map((scopes) => ({
      type: 'oauth2' as const,
      scopes,
    }));
    const annotations: AgentCapabilityAnnotations = {
      ...DEFAULT_ANNOTATIONS,
      ...definition.annotations,
    };
    return {
      name: definition.name,
      title: definition.title,
      description: definition.description,
      inputSchema: z.toJSONSchema(definition.inputSchema, {
        target: 'draft-7',
      }) as Record<string, unknown>,
      outputSchema: z.toJSONSchema(definition.outputSchema, {
        target: 'draft-7',
      }) as Record<string, unknown>,
      annotations,
      securitySchemes,
      _meta: {
        securitySchemes,
        'trainingload/capabilityVersion': MCP_CAPABILITY_SCHEMA_VERSION,
        'trainingload/outputBudgetBytes':
          definition.outputBudgetBytes ?? 128 * 1024,
      },
    };
  }
}
