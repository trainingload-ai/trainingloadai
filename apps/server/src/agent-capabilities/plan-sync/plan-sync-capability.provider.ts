import { Injectable } from '@nestjs/common';
import { MCP_SCOPE } from '@/oauth/oauth-scopes';
import type {
  AgentCapabilityDefinition,
  AgentCapabilityProvider,
} from '../capability.types';
import {
  getPlanSyncStatusInputSchema,
  planSyncEnvelopeSchema,
  syncWorkoutsInputSchema,
  validatePlanSyncInputSchema,
  withdrawWorkoutsInputSchema,
} from './plan-sync.contract';
import { PlanSyncService } from './plan-sync.service';

export const MCP_PLAN_WRITE_SCOPE = 'plan:write';

@Injectable()
export class PlanSyncCapabilityProvider implements AgentCapabilityProvider {
  constructor(private readonly planSync: PlanSyncService) {}

  definitions(): AgentCapabilityDefinition[] {
    return [
      this.validatePlanSync(),
      this.syncWorkoutsToPlatform(),
      this.withdrawSyncedWorkouts(),
      this.getPlanSyncStatus(),
    ];
  }

  private validatePlanSync(): AgentCapabilityDefinition<
    typeof validatePlanSyncInputSchema,
    typeof planSyncEnvelopeSchema
  > {
    return {
      name: 'validate_plan_sync',
      title: 'Validate workouts for third-party platform sync',
      description:
        'Side-effect-free dry run for user- or agent-designed workouts. Checks Trainingload.ai workout DSL syntax, target platform connection/permissions, platform compilation compatibility (lossless/degraded/unsupported), and calendar date conflicts. Always call this before sync_workouts_to_platform.',
      inputSchema: validatePlanSyncInputSchema,
      outputSchema: planSyncEnvelopeSchema,
      requiredScopes: [MCP_SCOPE.PLAN_READ],
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      execute: (context, input) =>
        this.planSync.validatePlanSync(context.userId, input),
    };
  }

  private syncWorkoutsToPlatform(): AgentCapabilityDefinition<
    typeof syncWorkoutsInputSchema,
    typeof planSyncEnvelopeSchema
  > {
    return {
      name: 'sync_workouts_to_platform',
      title: 'Sync workouts to connected third-party platforms',
      description:
        'Persist validated single or batch workouts with a caller idempotencyKey and push them to connected third-party sports platforms (Garmin, Suunto, Wahoo, COROS, Intervals.icu). Returns succeeded/partial_success/failed with per-item receipts and actionable structured errors (agent_fixable, user_action_required, transient_retryable, conflict).',
      inputSchema: syncWorkoutsInputSchema,
      outputSchema: planSyncEnvelopeSchema,
      requiredScopes: [MCP_PLAN_WRITE_SCOPE],
      advertiseForScopeUpgrade: true,
      timeoutMs: 20_000,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
      rateLimit: {
        userPerMinute: 20,
        clientPerMinute: 120,
        maxUserConcurrency: 1,
        maxToolConcurrency: 4,
      },
      execute: (context, input) =>
        this.planSync.syncWorkouts(context.userId, input),
    };
  }

  private withdrawSyncedWorkouts(): AgentCapabilityDefinition<
    typeof withdrawWorkoutsInputSchema,
    typeof planSyncEnvelopeSchema
  > {
    return {
      name: 'withdraw_synced_workouts',
      title: 'Withdraw synced workouts from third-party platforms',
      description:
        'Withdraw previously synced workouts from connected third-party platforms (and optionally remove the uncompleted local workout) using an idempotencyKey. Returns per-item status and actionable structured errors.',
      inputSchema: withdrawWorkoutsInputSchema,
      outputSchema: planSyncEnvelopeSchema,
      requiredScopes: [MCP_PLAN_WRITE_SCOPE],
      advertiseForScopeUpgrade: true,
      timeoutMs: 20_000,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
      rateLimit: {
        userPerMinute: 20,
        clientPerMinute: 120,
        maxUserConcurrency: 1,
        maxToolConcurrency: 4,
      },
      execute: (context, input) =>
        this.planSync.withdrawWorkouts(context.userId, input),
    };
  }

  private getPlanSyncStatus(): AgentCapabilityDefinition<
    typeof getPlanSyncStatusInputSchema,
    typeof planSyncEnvelopeSchema
  > {
    return {
      name: 'get_plan_sync_status',
      title: 'Get third-party workout sync status',
      description:
        'Read the latest sync or asynchronous delivery status (for example Garmin Connect queued deliveries) by workoutIds or deliveryIds, returning structured actionable errors if a delivery failed, conflicted, or was rate-limited.',
      inputSchema: getPlanSyncStatusInputSchema,
      outputSchema: planSyncEnvelopeSchema,
      requiredScopes: [MCP_SCOPE.PLAN_READ],
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      execute: (context, input) =>
        this.planSync.getSyncStatus(context.userId, input),
    };
  }
}
