import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { BusinessException } from '@/filters/business-exception/business.exception';
import { ProviderRateLimitError } from '@/integrations/external-provider/provider-rate-limit';
import type {
  PlanSyncConflict,
  PlanSyncError,
  PlanSyncProviderId,
} from './plan-sync.contract';

export function settingsIntegrationsUrl(): string {
  const origin =
    process.env.CLIENT_PUBLIC_URL?.trim() ||
    process.env.SELF_HOST_SITE_ADDRESS?.trim() ||
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    'https://www.trainingload.ai';
  try {
    return new URL('/settings/integrations', origin).href;
  } catch {
    return 'https://www.trainingload.ai/settings/integrations';
  }
}

export function sanitizeProviderCode(
  raw: string | null | undefined,
): string | null {
  if (!raw) return null;
  const normalized = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_:-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return normalized || null;
}

export function buildAgentFixableError(args: {
  code: string;
  providerCode?: string | null;
  message: string;
  field?: string | null;
  constraint?: Record<string, unknown> | null;
  suggestedFix: string;
}): PlanSyncError {
  return {
    category: 'agent_fixable',
    code: args.code,
    provider_code: sanitizeProviderCode(args.providerCode),
    message: args.message,
    retryable: false,
    agent_next_action: 'fix_payload_and_revalidate',
    field: args.field ?? null,
    constraint: args.constraint ?? null,
    suggested_fix: args.suggestedFix,
    retry_after_seconds: null,
    user_action_url: null,
    required_user_steps: null,
    conflict: null,
  };
}

export function buildUserActionRequiredError(args: {
  code: string;
  providerCode?: string | null;
  message: string;
  requiredUserSteps: string[];
  userActionUrl?: string;
}): PlanSyncError {
  return {
    category: 'user_action_required',
    code: args.code,
    provider_code: sanitizeProviderCode(args.providerCode),
    message: args.message,
    retryable: false,
    agent_next_action: 'ask_user_to_reconnect_or_enable',
    field: null,
    constraint: null,
    suggested_fix: null,
    retry_after_seconds: null,
    user_action_url: args.userActionUrl ?? settingsIntegrationsUrl(),
    required_user_steps: args.requiredUserSteps,
    conflict: null,
  };
}

export function buildTransientRetryableError(args: {
  code: string;
  providerCode?: string | null;
  message: string;
  retryAfterSeconds: number;
}): PlanSyncError {
  return {
    category: 'transient_retryable',
    code: args.code,
    provider_code: sanitizeProviderCode(args.providerCode),
    message: args.message,
    retryable: true,
    agent_next_action: 'retry_failed_items_after_delay',
    field: null,
    constraint: null,
    suggested_fix: null,
    retry_after_seconds: Math.max(1, Math.ceil(args.retryAfterSeconds)),
    user_action_url: null,
    required_user_steps: null,
    conflict: null,
  };
}

export function buildConflictError(args: {
  code: string;
  providerCode?: string | null;
  message: string;
  conflict: PlanSyncConflict;
}): PlanSyncError {
  return {
    category: 'conflict',
    code: args.code,
    provider_code: sanitizeProviderCode(args.providerCode),
    message: args.message,
    retryable: false,
    agent_next_action: 'ask_user_conflict_resolution',
    field: null,
    constraint: null,
    suggested_fix: null,
    retry_after_seconds: null,
    user_action_url: null,
    required_user_steps: null,
    conflict: args.conflict,
  };
}

export function workoutField(index: number | undefined, suffix: string) {
  return index === undefined ? suffix : `workouts[${index}].${suffix}`;
}

export function mapWorkoutDslError(
  error: unknown,
  workoutIndex?: number,
): PlanSyncError {
  const issues = (
    error as {
      issues?: Array<{ code?: string; message?: string; path?: string }>;
    } | null
  )?.issues;
  const first = issues?.[0];
  const rawMessage =
    first?.message ??
    (error instanceof Error ? error.message : 'Workout syntax is invalid.');
  return buildAgentFixableError({
    code: 'WORKOUT_DSL_INVALID',
    providerCode: first?.code ?? 'WORKOUT_DSL_INVALID',
    message: `Workout definition could not be parsed: ${rawMessage}`,
    field: workoutField(workoutIndex, 'workoutText'),
    constraint: {
      supportedSyntax:
        'One step per line, e.g. "warmup 10m", "work 30m pace z2", "repeat 4 { work 1km, recovery 2m }", "cooldown 10m".',
      minimalExamples: {
        endurance:
          'warmup 10m hr z2\nrepeat 4 { work 1km pace 4:15-4:30/km, recovery 2m }\ncooldown 10m',
        strength: 'Back Squat: 4x6 @ 80kg rest 120s\nPlank: 3x60s rest 45s',
      },
      guideTool: 'get_bridge_guide({ topic: "workout-dsl" })',
    },
    suggestedFix:
      'Rewrite workoutText using valid Trainingload.ai endurance or strength DSL syntax (call get_bridge_guide with topic "workout-dsl" if unsure; note m=minutes, use meters/km for distance) and re-run preview_workouts.',
  });
}

export function providerDisplayName(provider: PlanSyncProviderId) {
  return {
    garmin: 'Garmin Connect',
    suunto: 'Suunto',
    wahoo: 'Wahoo',
    coros: 'COROS',
    intervals_icu: 'Intervals.icu',
    hevy: 'Hevy',
    lyfta: 'Lyfta',
    wger: 'Wger',
  }[provider];
}

function extractMessage(error: unknown): string {
  if (error instanceof BusinessException) {
    const response = error.getResponse();
    if (
      typeof response === 'object' &&
      response !== null &&
      'message' in response
    ) {
      return String(
        (response as { message?: unknown }).message ?? error.message,
      );
    }
  }
  if (error instanceof Error) return error.message;
  return String(error ?? 'UNKNOWN_ERROR');
}

export type ExtraProviderRuntimeErrorMapper = (
  provider: PlanSyncProviderId,
  error: unknown,
  context?: {
    workoutIndex?: number;
    workoutId?: string | null;
    scheduledDate?: string | null;
  },
) => PlanSyncError | null;

export function mapProviderRuntimeError(
  provider: PlanSyncProviderId,
  error: unknown,
  context?: {
    workoutIndex?: number;
    workoutId?: string | null;
    scheduledDate?: string | null;
  },
  extraErrorMapper?: ExtraProviderRuntimeErrorMapper,
): PlanSyncError {
  const extraMapped = extraErrorMapper?.(provider, error, context);
  if (extraMapped) {
    return extraMapped;
  }

  const label = providerDisplayName(provider);
  const prefix = provider.toUpperCase();

  if (error instanceof ProviderRateLimitError) {
    const retryAfter = Math.max(
      1,
      Math.ceil((error.retryAt.getTime() - Date.now()) / 1_000),
    );
    return buildTransientRetryableError({
      code: 'PROVIDER_RATE_LIMITED',
      providerCode: `${prefix}_RATE_LIMITED`,
      message: `${label} is temporarily rate limiting requests. Retry failed items after ${retryAfter} seconds.`,
      retryAfterSeconds: retryAfter,
    });
  }

  const message = extractMessage(error);
  const upper = message.toUpperCase();

  if (
    upper.includes('NOT_CONNECTED') ||
    upper.includes('TOKEN_EXPIRED') ||
    upper.includes('TOKEN_REFRESH_FAILED') ||
    upper.includes('TOKEN_INCOMPLETE') ||
    upper.includes('CREDENTIAL_MISSING') ||
    upper.includes('AUTHORIZATION_UNAVAILABLE') ||
    upper.includes('AUTHORIZATION_CHANGED')
  ) {
    return buildUserActionRequiredError({
      code: 'PROVIDER_NOT_CONNECTED',
      providerCode: sanitizeProviderCode(upper) ?? `${prefix}_NOT_CONNECTED`,
      message: `${label} is not connected or its authorization needs renewal.`,
      requiredUserSteps: [
        `Open Trainingload.ai integration settings and connect or re-authorize ${label}.`,
        'Enable planned workout export for this connection.',
      ],
    });
  }

  if (
    upper.includes('PERMISSION_REQUIRED') ||
    upper.includes('MISSING_PERMISSION') ||
    upper.includes('EXPORT_DISABLED') ||
    error instanceof ForbiddenException
  ) {
    return buildUserActionRequiredError({
      code: 'PROVIDER_EXPORT_PERMISSION_REQUIRED',
      providerCode:
        sanitizeProviderCode(upper) ?? `${prefix}_PERMISSION_REQUIRED`,
      message: `${label} workout export permission or export toggle is not enabled for this account.`,
      requiredUserSteps: [
        `Open ${label} settings in Trainingload.ai.`,
        `Grant workout export permission and turn on planned workout export.`,
      ],
    });
  }

  if (
    upper.includes('INTEGRATION_DISABLED') ||
    upper.includes('TRAINING_UNAVAILABLE') ||
    error instanceof ServiceUnavailableException
  ) {
    return buildUserActionRequiredError({
      code: 'PROVIDER_FEATURE_UNAVAILABLE',
      providerCode: sanitizeProviderCode(upper) ?? `${prefix}_UNAVAILABLE`,
      message: `${label} planned workout export is unavailable for this deployment or account region (e.g. Garmin China accounts do not support Garmin Training API).`,
      requiredUserSteps: [
        `Verify ${label} workout export availability in Trainingload.ai integration settings.`,
      ],
    });
  }

  if (upper.includes('GARMIN_WARNINGS_NOT_ACCEPTED')) {
    return buildAgentFixableError({
      code: 'DEGRADED_EXPORT_CONFIRMATION_REQUIRED',
      providerCode: 'GARMIN_WARNINGS_NOT_ACCEPTED',
      message:
        'Garmin Connect will export this workout with minor approximations (degraded compatibility).',
      field: 'acceptDegraded',
      constraint: { acceptDegraded: true },
      suggestedFix:
        'Review the returned warnings with the user, then either refine workoutText or re-call sync_workouts_to_platform with acceptDegraded: true.',
    });
  }

  if (
    upper.includes('REMOTE_WORKOUT_CHANGED') ||
    upper.includes('REMOTE_SCHEDULE_CHANGED') ||
    upper.includes('RESOURCE_HAS_UNRESOLVED_DELIVERY') ||
    upper.includes('LOCAL_WORKOUT_CHANGED') ||
    upper.includes('IDEMPOTENCY') ||
    upper.includes('CREATION KEY WAS ALREADY USED') ||
    upper.includes('PLAN_PROPOSAL_CONFLICT') ||
    error instanceof ConflictException
  ) {
    const type: PlanSyncConflict['type'] = upper.includes('REMOTE_')
      ? 'remote_modified'
      : upper.includes('UNRESOLVED_DELIVERY')
        ? 'unresolved_delivery'
        : upper.includes('CREATION KEY') || upper.includes('IDEMPOTENCY')
          ? 'idempotency_payload_mismatch'
          : 'local_modified';
    return buildConflictError({
      code:
        type === 'idempotency_payload_mismatch'
          ? 'IDEMPOTENCY_KEY_CONFLICT'
          : 'WORKOUT_SYNC_CONFLICT',
      providerCode: sanitizeProviderCode(upper) ?? `${prefix}_CONFLICT`,
      message:
        type === 'idempotency_payload_mismatch'
          ? 'This idempotencyKey was already used with different workout content.'
          : `${label} detected a concurrent change or unresolved delivery for this workout.`,
      conflict: {
        type,
        existingWorkoutId: context?.workoutId ?? null,
        existingName: null,
        scheduledDate: context?.scheduledDate ?? null,
        resolutionOptions:
          type === 'idempotency_payload_mismatch'
            ? ['reschedule', 'skip']
            : ['refresh_status', 'overwrite', 'skip'],
      },
    });
  }

  if (
    upper.includes('DELIVERY_BUSY') ||
    upper.includes('RESULT_UNKNOWN') ||
    upper.includes('DELETE_NOT_VISIBLE') ||
    upper.includes('TIMEOUT') ||
    upper.includes('ECONNRESET') ||
    upper.includes('ETIMEDOUT')
  ) {
    return buildTransientRetryableError({
      code: 'PROVIDER_TEMPORARILY_UNAVAILABLE',
      providerCode: sanitizeProviderCode(upper) ?? `${prefix}_BUSY`,
      message: `${label} sync is temporarily busy or returned an uncertain response. Check status or retry shortly.`,
      retryAfterSeconds: 10,
    });
  }

  if (
    error instanceof BadRequestException ||
    error instanceof UnprocessableEntityException ||
    error instanceof NotFoundException ||
    (error instanceof Error &&
      error.name === 'WorkoutDefinitionValidationError')
  ) {
    return buildAgentFixableError({
      code: 'INVALID_WORKOUT_REQUEST',
      providerCode: sanitizeProviderCode(upper) ?? `${prefix}_INVALID_REQUEST`,
      message: `${label} could not accept the workout request: ${message.slice(0, 240)}`,
      field: workoutField(context?.workoutIndex, 'workoutText'),
      constraint: null,
      suggestedFix:
        'Check workoutId, scheduledDate, sportType, and workoutText, then re-run preview_workouts.',
    });
  }

  return buildTransientRetryableError({
    code: 'PROVIDER_SYNC_FAILED',
    providerCode: `${prefix}_SYNC_FAILED`,
    message: `${label} sync failed unexpectedly. Retry only the failed items shortly.`,
    retryAfterSeconds: 15,
  });
}
