import type { ConfigService } from '@nestjs/config';
import type { Prisma } from '@prisma/client';
import type { Request } from 'express';
import type { PlanDeliverySnapshot } from '@/api/plan/application/plan-delivery-read.service';
import type { WorkoutDeliveryPolicyPort } from '@/api/plan/application/workout-delivery-policy.port';
import type { OAuthChallengeOptions } from '@/oauth/oauth-bearer.service';
import type { AgentAuthenticatedIdentity } from '../auth/mcp-access-token.service';
import type {
  PlanSyncError,
  PlanSyncProviderId,
} from '../plan-sync/plan-sync.contract';
import type { PlanSyncPlatformAdapter } from '../plan-sync/plan-sync-platform.registry';

/** Deployment mode for MCP endpoints and setup guide generation. */
export type McpDeploymentMode = 'local' | 'cloud';

export const MCP_DEPLOYMENT_MODE = Symbol('MCP_DEPLOYMENT_MODE');

/** Port 1: Optional OAuth 2.1 Bearer verifier (injected by Managed Cloud). */
export const AGENT_OAUTH_VERIFIER = Symbol('AGENT_OAUTH_VERIFIER');

export type AgentOAuthVerificationOptions = {
  resourcePath: `/${string}`;
  fallbackResourcePaths?: Array<`/${string}`>;
  requiredScopes?: string[];
};

export type AgentOAuthVerificationResult =
  | {
      ok: true;
      identity: AgentAuthenticatedIdentity;
    }
  | {
      ok: false;
      reason:
        | 'invalid_token'
        | 'insufficient_scope'
        | 'verification_unavailable';
      missingScopes?: string[];
    };

export interface AgentOAuthVerifierPort {
  verifyOAuthToken(
    req: Request,
    authorization: string | string[] | undefined,
    rawToken: string,
    options: AgentOAuthVerificationOptions,
  ): Promise<AgentOAuthVerificationResult>;
  unauthorizedHeader(req: Request, options?: OAuthChallengeOptions): string;
  getProtectedResourceMetadataUrl(
    req: Request,
    resourcePath?: `/${string}`,
  ): string;
}

/** Port 2: Optional transactional OAuth grant/token lock for write proposals (Managed Cloud). */
export const AGENT_OAUTH_ACCESS_LOCK = Symbol('AGENT_OAUTH_ACCESS_LOCK');

export type LockedOAuthProposalAccess = {
  label: string;
  expiresAt: Date | null;
  scopes: string[];
};

export interface AgentOAuthAccessLockPort {
  lockOAuthProposalAccess(
    tx: Prisma.TransactionClient,
    subject: {
      userId: string;
      clientId: string;
      credentialVersion: string;
      tokenId: string;
    },
    requiredScopes: readonly string[],
  ): Promise<LockedOAuthProposalAccess | null>;
}

/** Port 3: Extra platform adapters & provider runtime error mapping (Garmin/Suunto/Wahoo/COROS in Managed). */
export const PLAN_SYNC_EXTRA_ADAPTERS = Symbol('PLAN_SYNC_EXTRA_ADAPTERS');

export interface PlanSyncExtraAdaptersPort {
  getAdapters(): readonly PlanSyncPlatformAdapter[];
  mapProviderError?(
    provider: PlanSyncProviderId,
    error: unknown,
    context?: {
      workoutIndex?: number;
      workoutId?: string | null;
      scheduledDate?: string | null;
    },
  ): PlanSyncError | null;
}

/** Port 4: Extra workout conversion compilers & delivery readiness facts (Garmin/Suunto/Wahoo/COROS in Managed). */
export const WORKOUT_CONVERSION_EXTRA_COMPILERS = Symbol(
  'WORKOUT_CONVERSION_EXTRA_COMPILERS',
);

export type WorkoutConversionIssue = {
  code: string;
  path: string;
  severity: 'ERROR' | 'WARNING';
};

export type WorkoutConversionResult = {
  status: string;
  issues: WorkoutConversionIssue[];
};

export type DeliveryFactsConnectionRow = {
  id: string;
  provider: string;
  status: string;
  region: string;
  externalAthleteId: string | null;
  metadata: unknown;
  updatedAt: Date;
  planSyncState: {
    userId: string;
    leaseToken: string | null;
    blockedReason: string | null;
    nextRetryAt: Date | null;
  } | null;
};

export type DeliveryFactsProviderContext = {
  extraBindingParts: unknown[];
  resolveRegion(
    provider: PlanSyncProviderId,
    connection: DeliveryFactsConnectionRow,
  ): string;
  isAutomaticExportEnabled(
    provider: PlanSyncProviderId,
    connection: DeliveryFactsConnectionRow,
  ): boolean;
  resolveAuthEpoch(
    provider: PlanSyncProviderId,
    connection: DeliveryFactsConnectionRow,
  ): string | null;
  resolveBindingEpoch(
    provider: PlanSyncProviderId,
    connection: DeliveryFactsConnectionRow,
  ): unknown;
  isInFlight(
    provider: PlanSyncProviderId,
    connection: DeliveryFactsConnectionRow,
  ): boolean;
  isTrackedWorkout(
    provider: PlanSyncProviderId,
    connection: DeliveryFactsConnectionRow,
    workoutId: string | undefined,
  ): boolean;
  assessUnavailable(args: {
    provider: PlanSyncProviderId;
    region: string;
    automatic: boolean;
    connection: DeliveryFactsConnectionRow;
    blockedReason: string | null | undefined;
    config?: ConfigService;
    includeIntervalsWeekWarning: boolean;
  }): string[];
};

export interface WorkoutConversionExtraCompilersPort {
  compile?(
    provider: PlanSyncProviderId,
    snapshot: PlanDeliverySnapshot,
    unitSystem: 'METRIC' | 'IMPERIAL',
  ): Promise<WorkoutConversionResult | null> | WorkoutConversionResult | null;
  loadDeliveryFactsContext?(
    tx: Prisma.TransactionClient,
    userId: string,
    config?: ConfigService,
  ): Promise<DeliveryFactsProviderContext>;
}

/** Port 5: Operational kill-switch & per-provider pause gate. */
export const DELIVERY_KILL_SWITCH_PORT = Symbol('DELIVERY_KILL_SWITCH_PORT');

export type DeliveryKillSwitchResult =
  | { paused: false }
  | {
      paused: true;
      code: 'DELIVERY_PAUSED' | 'PROVIDER_PAUSED';
      message: string;
    };

export interface DeliveryKillSwitchPort {
  isDeliveryProviderPaused(provider: string): boolean;
  isMcpDeliveryGloballyPaused(): boolean;
  evaluateDeliveryKillSwitch(provider: string): DeliveryKillSwitchResult;
}

/** Per-workout delivery policy port used by Calendar/Delivery change & execution services. */
export const MCP_WORKOUT_DELIVERY_POLICY = Symbol(
  'MCP_WORKOUT_DELIVERY_POLICY',
);

export type DeliveryPolicyTargetBinding = {
  connectionId: string;
  provider: PlanSyncProviderId;
  externalAthleteId: string;
  authEpoch?: string | null;
};

export type UpsertWorkoutDeliveryPolicyInput = {
  userId: string;
  workoutId: string;
  workoutRevision: number;
  mode: 'LOCAL' | 'ONLY';
  allowedTargets?: DeliveryPolicyTargetBinding[];
  explicitWithdrawTargets?: DeliveryPolicyTargetBinding[];
  suppressedTargets?: string[];
  lossSummaryDigest?: string | null;
  preservePriorWithdrawals?: boolean;
};

export interface McpWorkoutDeliveryPolicyPort
  extends WorkoutDeliveryPolicyPort {
  setPolicy(
    input: UpsertWorkoutDeliveryPolicyInput,
    tx?: Prisma.TransactionClient,
  ): Promise<unknown>;
  authorizeExplicitSend(
    args: {
      userId: string;
      workoutId: string;
      workoutRevision: number;
      targets: DeliveryPolicyTargetBinding[];
      lossSummaryDigest?: string | null;
    },
    tx?: Prisma.TransactionClient,
  ): Promise<unknown>;
  authorizeExplicitWithdrawal(
    args: {
      userId: string;
      workoutId: string;
      workoutRevision: number;
      targets: DeliveryPolicyTargetBinding[];
    },
    tx?: Prisma.TransactionClient,
  ): Promise<unknown>;
  recordExplicitWithdrawal(
    userId: string,
    workoutId: string,
    workoutRevision: number,
    connectionId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<unknown>;
  clearPolicy(
    userId: string,
    workoutId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<void>;
}

/** Admission store port (PostgreSQL advisory locks vs PGlite in-memory admission). */
export const CAPABILITY_ADMISSION_STORE = Symbol('CAPABILITY_ADMISSION_STORE');

export type CapabilityRateWindowConfig = {
  limit: number;
  windowMs: number;
};

export type CapabilityConcurrencyLimits = {
  total: number;
  tool: number;
  source: number;
};

export type CapabilityAdmissionLease = {
  release: () => Promise<void>;
  stopRenewing: () => void;
};

export interface CapabilityAdmissionStore {
  admit(
    subject: string,
    toolName: string,
    rates: Map<string, CapabilityRateWindowConfig>,
    limits: CapabilityConcurrencyLimits,
  ): Promise<CapabilityAdmissionLease>;
}
