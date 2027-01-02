import {
  isSelfHostModeEnabled,
  MAX_SAFE_TIMEOUT_MS,
  parseBoundedFloatEnv,
  parseLocalStartHour,
  parseNonNegativeIntEnv,
  parsePositiveIntEnv,
} from '@/utils/config-number.util';
import { DEFAULT_LOCAL_STORAGE_PATH } from '@/storage/storage-path';

export interface RedisConfigType {
  host: string;
  port: string;
  password: string;
  database: number;
  ttl: string;
}

export interface JWTConfigType {
  secret: string;
  expiryTime: string;
}

/** Preserve the existing default-on flags and lowercase environment aliases. */
function enabledByDefault(value?: string) {
  if (value == null || value.trim() === '') return true;
  return value.trim().toLowerCase() === 'true';
}

const MAX_SAFE_JITTER_MINUTES = Math.floor(MAX_SAFE_TIMEOUT_MS / 60_000);
const MAX_SAFE_LEASE_MS = 3_600_000;
const MAX_SAFE_LEASE_SECONDS = 86_400;
const MAX_SAFE_WINDOW_MINUTES = 1_440;
const MAX_SAFE_CONFIG_DAYS = 3_650;

const config = () => ({
  port: parsePositiveIntEnv(process.env.PORT, 3000, { min: 1, max: 65_535 }),
  athleteState: {
    evidenceEnabled: enabledByDefault(
      process.env.ATHLETE_STATE_EVIDENCE_ENABLED ??
        process.env.athlete_state_evidence_enabled,
    ),
    assessmentShadowEnabled: enabledByDefault(
      process.env.ATHLETE_STATE_ASSESSMENT_SHADOW_ENABLED ??
        process.env.athlete_state_assessment_shadow_enabled,
    ),
    caseEnabled: enabledByDefault(
      process.env.COACH_ASSESSMENT_CASE_ENABLED ??
        process.env.coach_assessment_case_enabled,
    ),
    homeInquiryEnabled: enabledByDefault(
      process.env.COACH_ASSESSMENT_HOME_INQUIRY_ENABLED ??
        process.env.coach_assessment_home_inquiry_enabled,
    ),
    planDecisionEnabled: enabledByDefault(
      process.env.COACH_ASSESSMENT_PLAN_DECISION_ENABLED ??
        process.env.coach_assessment_plan_decision_enabled,
    ),
    followupEnabled: enabledByDefault(
      process.env.COACH_ASSESSMENT_FOLLOWUP_ENABLED ??
        process.env.coach_assessment_followup_enabled,
    ),
  },
  database: {
    type: process.env.DATABASE_TYPE,
    host: process.env.DATABASE_HOST,
    port: parsePositiveIntEnv(process.env.DATABASE_PORT, 3306, {
      min: 1,
      max: 65_535,
    }),
    user: process.env.DATABASE_USER,
    password: process.env.DATABASE_PASSWORD,
    database: process.env.DATABASE_DATABASE,
    name: process.env.DATABASE_NAME,
  },
  aiTodayWeather: {
    enabled: process.env.AI_TODAY_WEATHER_ENABLED === 'true',
    rolloutPercent: parseNonNegativeIntEnv(
      process.env.AI_TODAY_WEATHER_ROLLOUT_PERCENT,
      5,
      { min: 0, max: 100, outOfRange: 'clamp' },
    ),
  },
  aiCoach: {
    turnInputTokenSoftLimit: parsePositiveIntEnv(
      process.env.AI_COACH_TURN_INPUT_TOKEN_SOFT_LIMIT,
      250_000,
    ),
  },
  activityWeather: {
    enabled: process.env.ACTIVITY_WEATHER_ENABLED === 'true',
    pollMs: parsePositiveIntEnv(
      process.env.ACTIVITY_WEATHER_WORKER_POLL_MS,
      1_000,
    ),
    batchSize: parsePositiveIntEnv(
      process.env.ACTIVITY_WEATHER_WORKER_BATCH_SIZE,
      5,
    ),
    concurrency: parsePositiveIntEnv(
      process.env.ACTIVITY_WEATHER_WORKER_CONCURRENCY,
      1,
    ),
    maxAttempts: parsePositiveIntEnv(
      process.env.ACTIVITY_WEATHER_WORKER_MAX_ATTEMPTS,
      3,
    ),
    leaseMs: parsePositiveIntEnv(
      process.env.ACTIVITY_WEATHER_WORKER_LEASE_MS,
      5 * 60_000,
      { min: 60_000, max: MAX_SAFE_LEASE_MS },
    ),
  },
  JWT: {
    secret: process.env.AUTH_SECRET,
    expiryTime: process.env.JWT_EXPIRY_TIME || '1d',
  },
  redis: {
    host: process.env.REDIS_HOST ?? '127.0.0.1',
    port: process.env.REDIS_PORT,
    password: process.env.REDIS_PASSWORD,
    database: process.env.REDIS_DB,
    ttl: process.env.REDIS_TTL,
  },
  STORAGE_STRATEGY: process.env.STORAGE_STRATEGY || 'LOCAL',
  LOCAL_STORAGE_PATH:
    process.env.LOCAL_STORAGE_PATH || DEFAULT_LOCAL_STORAGE_PATH,
  LOCAL_STORAGE_CACHE_PATH:
    process.env.LOCAL_STORAGE_CACHE_PATH || '/data/cache/storage',

  elevation: {
    provider: process.env.ELEVATION_PROVIDER || undefined,
    dataPath: process.env.ELEVATION_DATA_PATH || '/data/elevation',
    tileZoom: parsePositiveIntEnv(process.env.ELEVATION_TILE_ZOOM, 13, {
      min: 1,
      max: 24,
    }),
  },

  thirdPartyScheduler: {
    cron: process.env.THIRD_PARTY_SCHEDULER_CRON || '*/5 * * * *',
    startHourLocal: parseLocalStartHour(
      process.env.THIRD_PARTY_SCHEDULER_START_HOUR_LOCAL,
      2,
    ),
    windowStartMinuteLocal: parsePositiveIntEnv(
      process.env.THIRD_PARTY_SCHEDULER_WINDOW_START_MINUTE_LOCAL,
      60,
      { min: 1, max: MAX_SAFE_WINDOW_MINUTES },
    ),
    windowSpanMinutes: parsePositiveIntEnv(
      process.env.THIRD_PARTY_SCHEDULER_WINDOW_SPAN_MINUTES,
      180,
      { min: 1, max: MAX_SAFE_WINDOW_MINUTES },
    ),
    staleStartedMinutes: parseBoundedFloatEnv(
      process.env.THIRD_PARTY_SCHEDULER_STALE_STARTED_MINUTES,
      60,
      { min: 0.01, max: MAX_SAFE_JITTER_MINUTES },
    ),
    batchSize: parsePositiveIntEnv(
      process.env.THIRD_PARTY_SCHEDULER_BATCH_SIZE,
      50,
    ),
  },
  thirdPartyWebhookWorker: {
    pollMs: parsePositiveIntEnv(
      process.env.THIRD_PARTY_WEBHOOK_WORKER_POLL_MS,
      1000,
    ),
    batchSize: parsePositiveIntEnv(
      process.env.THIRD_PARTY_WEBHOOK_WORKER_BATCH_SIZE,
      10,
    ),
    maxAttempts: parsePositiveIntEnv(
      process.env.THIRD_PARTY_WEBHOOK_WORKER_MAX_ATTEMPTS,
      8,
    ),
    staleAfterMs: parsePositiveIntEnv(
      process.env.THIRD_PARTY_WEBHOOK_WORKER_STALE_AFTER_MS,
      5 * 60_000,
    ),
  },
  intervalsIcu: {
    apiBaseUrl:
      process.env.INTERVALS_ICU_API_BASE_URL || 'https://intervals.icu/api/v1',
    oauth: {
      clientID: process.env.INTERVALS_ICU_OAUTH_CLIENT_ID,
      clientSecret: process.env.INTERVALS_ICU_OAUTH_CLIENT_SECRET,
      redirectUri: process.env.INTERVALS_ICU_OAUTH_REDIRECT_URI,
      authorizeUrl:
        process.env.INTERVALS_ICU_OAUTH_AUTHORIZE_URL ||
        'https://intervals.icu/oauth/authorize',
      tokenUrl:
        process.env.INTERVALS_ICU_OAUTH_TOKEN_URL ||
        'https://intervals.icu/api/oauth/token',
    },
    webhook: {
      secret: process.env.INTERVALS_ICU_WEBHOOK_SECRET,
      callbackUrl: process.env.INTERVALS_ICU_WEBHOOK_CALLBACK_URL,
    },
  },

  // 用于保护内部接口的共享密钥，优先使用该值
  internalApiSecret:
    process.env.INTERNAL_API_SECRET ||
    process.env.BETTER_AUTH_SECRET ||
    process.env.AUTH_SECRET,
  externalProviderCredentialSecret:
    process.env.EXTERNAL_PROVIDER_CREDENTIAL_SECRET?.trim(),

  importItemWorker: {
    enabled: (process.env.IMPORT_ITEM_WORKER_ENABLED ?? 'true') === 'true',
    pollMs: parsePositiveIntEnv(process.env.IMPORT_ITEM_WORKER_POLL_MS, 1000),
    batchSize: parsePositiveIntEnv(
      process.env.IMPORT_ITEM_WORKER_BATCH_SIZE,
      10,
    ),
    concurrency: parsePositiveIntEnv(
      process.env.IMPORT_ITEM_WORKER_CONCURRENCY,
      3,
    ),
    maxAttempts: parsePositiveIntEnv(
      process.env.IMPORT_ITEM_WORKER_MAX_ATTEMPTS,
      6,
    ),
    leaseMs: parsePositiveIntEnv(
      process.env.IMPORT_ITEM_WORKER_LEASE_MS,
      15 * 60_000,
      { min: 60_000 },
    ),
  },

  userPostProcessWorker: {
    coalesceQuietMs: parseNonNegativeIntEnv(
      process.env.USER_POST_PROCESS_COALESCE_QUIET_MS,
      3_000,
    ),
    coalesceMaxWaitMs: parseNonNegativeIntEnv(
      process.env.USER_POST_PROCESS_COALESCE_MAX_WAIT_MS,
      15_000,
    ),
    enabled:
      (process.env.USER_POST_PROCESS_WORKER_ENABLED ?? 'true') === 'true',
    pollMs: parsePositiveIntEnv(
      process.env.USER_POST_PROCESS_WORKER_POLL_MS,
      1000,
    ),
    batchSize: parsePositiveIntEnv(
      process.env.USER_POST_PROCESS_WORKER_BATCH_SIZE,
      5,
    ),
    concurrency: parsePositiveIntEnv(
      process.env.USER_POST_PROCESS_WORKER_CONCURRENCY,
      1,
    ),
    maxAttempts: parsePositiveIntEnv(
      process.env.USER_POST_PROCESS_WORKER_MAX_ATTEMPTS,
      6,
    ),
    leaseMs: parsePositiveIntEnv(
      process.env.USER_POST_PROCESS_WORKER_LEASE_MS,
      15 * 60_000,
      { min: 60_000 },
    ),
  },

  /**
   * 分析服务：用户调整 FTP/LTHR 等基准指标后，增量复算回溯的活动天数（环境变量 ANALYZE_RECOMPUTE_WINDOW_DAYS，默认 7）
   */
  analyze: {
    recomputeWindowDays: parsePositiveIntEnv(
      process.env.ANALYZE_RECOMPUTE_WINDOW_DAYS,
      7,
      { min: 1, max: MAX_SAFE_CONFIG_DAYS },
    ),
  },

  activityRecomputeWorker: {
    enabled:
      (process.env.ACTIVITY_RECOMPUTE_WORKER_ENABLED ?? 'true') === 'true',
    pollMs: parsePositiveIntEnv(
      process.env.ACTIVITY_RECOMPUTE_WORKER_POLL_MS,
      1000,
    ),
    batchSize: parsePositiveIntEnv(
      process.env.ACTIVITY_RECOMPUTE_WORKER_BATCH_SIZE,
      5,
    ),
    concurrency: parsePositiveIntEnv(
      process.env.ACTIVITY_RECOMPUTE_WORKER_CONCURRENCY,
      1,
    ),
    maxAttempts: parsePositiveIntEnv(
      process.env.ACTIVITY_RECOMPUTE_WORKER_MAX_ATTEMPTS,
      3,
    ),
    interJobYieldMs: parseNonNegativeIntEnv(
      process.env.ACTIVITY_RECOMPUTE_WORKER_INTER_JOB_YIELD_MS,
      500,
    ),
    rssBackpressureMiB: parseNonNegativeIntEnv(
      process.env.ACTIVITY_RECOMPUTE_WORKER_RSS_BACKPRESSURE_MIB,
      1920,
    ),
  },

  activityReplay: {
    globalConcurrency: parsePositiveIntEnv(
      process.env.ACTIVITY_REPLAY_GLOBAL_CONCURRENCY,
      2,
    ),
    dataRepairConcurrency: parsePositiveIntEnv(
      process.env.ACTIVITY_REPLAY_DATA_REPAIR_CONCURRENCY,
      1,
    ),
    leaseSeconds: parsePositiveIntEnv(
      process.env.ACTIVITY_REPLAY_LEASE_SECONDS,
      5 * 60,
      { min: 120, max: MAX_SAFE_LEASE_SECONDS },
    ),
  },

  activityAiReview: {
    // Retain the old timeout knob for recovery of interrupted manual requests.
    lockTimeoutMs: parsePositiveIntEnv(
      process.env.ACTIVITY_AI_REVIEW_WORKER_LOCK_TIMEOUT_MS,
      15 * 60_000,
    ),
  },

  activityMapThumbWorker: {
    provider:
      process.env.ACTIVITY_MAP_THUMB_PROVIDER ||
      (isSelfHostModeEnabled() ? 'local' : 'mapbox'),
    enabled:
      (process.env.ACTIVITY_MAP_THUMB_WORKER_ENABLED ?? 'true') === 'true',
    pollMs: parsePositiveIntEnv(
      process.env.ACTIVITY_MAP_THUMB_WORKER_POLL_MS,
      1000,
    ),
    batchSize: parsePositiveIntEnv(
      process.env.ACTIVITY_MAP_THUMB_WORKER_BATCH_SIZE,
      5,
    ),
    concurrency: parsePositiveIntEnv(
      process.env.ACTIVITY_MAP_THUMB_WORKER_CONCURRENCY,
      1,
    ),
    leaseMs: parsePositiveIntEnv(
      process.env.ACTIVITY_MAP_THUMB_WORKER_LEASE_MS,
      60_000,
    ),
  },

  accountDeletionWorker: {
    enabled: (process.env.ACCOUNT_DELETION_WORKER_ENABLED ?? 'true') === 'true',
    pollMs: parsePositiveIntEnv(
      process.env.ACCOUNT_DELETION_WORKER_POLL_MS,
      1000,
    ),
    batchSize: parsePositiveIntEnv(
      process.env.ACCOUNT_DELETION_WORKER_BATCH_SIZE,
      1,
    ),
    leaseMs: parsePositiveIntEnv(
      process.env.ACCOUNT_DELETION_WORKER_LEASE_MS,
      5 * 60_000,
    ),
  },

  userDataExportWorker: {
    enabled: (process.env.USER_DATA_EXPORT_WORKER_ENABLED ?? 'true') === 'true',
    pollMs: parsePositiveIntEnv(
      process.env.USER_DATA_EXPORT_WORKER_POLL_MS,
      1000,
    ),
    batchSize: parsePositiveIntEnv(
      process.env.USER_DATA_EXPORT_WORKER_BATCH_SIZE,
      1,
    ),
    leaseMs: parsePositiveIntEnv(
      process.env.USER_DATA_EXPORT_WORKER_LEASE_MS,
      5 * 60_000,
    ),
    retentionDays: parsePositiveIntEnv(
      process.env.USER_DATA_EXPORT_RETENTION_DAYS,
      7,
      { min: 1, max: MAX_SAFE_CONFIG_DAYS },
    ),
  },

  activityRecomputePolicy: {
    freeLookbackDays: parsePositiveIntEnv(
      process.env.ACTIVITY_RECOMPUTE_FREE_LOOKBACK_DAYS,
      7,
      { min: 1, max: MAX_SAFE_CONFIG_DAYS },
    ),
    vipLookbackDays: parsePositiveIntEnv(
      process.env.ACTIVITY_RECOMPUTE_VIP_LOOKBACK_DAYS,
      30,
      { min: 1, max: MAX_SAFE_CONFIG_DAYS },
    ),
    vipUserIds: (process.env.ACTIVITY_RECOMPUTE_VIP_USER_IDS ?? '')
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean),
    defaultTimezone: process.env.ACTIVITY_RECOMPUTE_DEFAULT_TIMEZONE,
    nightlyStartHour: parseLocalStartHour(
      process.env.ACTIVITY_RECOMPUTE_NIGHTLY_START_HOUR,
      2,
    ),
    nightlyJitterMinutes: parseNonNegativeIntEnv(
      process.env.ACTIVITY_RECOMPUTE_NIGHTLY_JITTER_MINUTES,
      60,
      { min: 0, max: MAX_SAFE_JITTER_MINUTES },
    ),
  },
});

export type ConfigType = typeof config;
export default config;
