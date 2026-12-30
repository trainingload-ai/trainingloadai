import { afterEach, describe, expect, it } from '@jest/globals';
import config from '../config';

describe('config environment variable safe parsing', () => {
  const touchedKeys = new Set<string>();
  const saved = new Map<string, string | undefined>();

  function setEnv(entries: Record<string, string | undefined>) {
    for (const [key, value] of Object.entries(entries)) {
      if (!saved.has(key)) {
        saved.set(key, process.env[key]);
      }
      touchedKeys.add(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }

  afterEach(() => {
    for (const key of touchedKeys) {
      const original = saved.get(key);
      if (original === undefined) delete process.env[key];
      else process.env[key] = original;
    }
    touchedKeys.clear();
    saved.clear();
  });

  it('rejects trailing garbage, negative numbers, and out-of-range ports', () => {
    setEnv({
      PORT: '3000abc',
      DATABASE_PORT: '70000',
      ELEVATION_TILE_ZOOM: '-3',
    });
    const parsed = config();
    expect(parsed.port).toBe(3000);
    expect(parsed.database.port).toBe(3306);
    expect(parsed.elevation.tileZoom).toBe(13);

    setEnv({ PORT: '8080', DATABASE_PORT: '5432', ELEVATION_TILE_ZOOM: '15' });
    const valid = config();
    expect(valid.port).toBe(8080);
    expect(valid.database.port).toBe(5432);
    expect(valid.elevation.tileZoom).toBe(15);
  });

  it('falls back to 5 for invalid AI_TODAY_WEATHER_ROLLOUT_PERCENT instead of 0 while allowing explicit 0', () => {
    setEnv({ AI_TODAY_WEATHER_ROLLOUT_PERCENT: 'abc' });
    expect(config().aiTodayWeather.rolloutPercent).toBe(5);

    setEnv({ AI_TODAY_WEATHER_ROLLOUT_PERCENT: '' });
    expect(config().aiTodayWeather.rolloutPercent).toBe(5);

    setEnv({ AI_TODAY_WEATHER_ROLLOUT_PERCENT: '0' });
    expect(config().aiTodayWeather.rolloutPercent).toBe(0);

    setEnv({ AI_TODAY_WEATHER_ROLLOUT_PERCENT: '150' });
    expect(config().aiTodayWeather.rolloutPercent).toBe(100);
  });

  it('blocks Infinity, floats, and 32-bit timer overflow across worker configs', () => {
    setEnv({
      IMPORT_ITEM_WORKER_POLL_MS: 'Infinity',
      IMPORT_ITEM_WORKER_BATCH_SIZE: '1.5',
      IMPORT_ITEM_WORKER_LEASE_MS: '2147483648',
      USER_POST_PROCESS_COALESCE_QUIET_MS: 'not-a-number',
      USER_POST_PROCESS_COALESCE_MAX_WAIT_MS: '2147483648',
      ANALYZE_RECOMPUTE_WINDOW_DAYS: '7days',
      ACTIVITY_AI_REVIEW_WORKER_LOCK_TIMEOUT_MS: 'Infinity',
      USER_DATA_EXPORT_RETENTION_DAYS: '0',
    });
    const parsed = config();
    expect(parsed.importItemWorker.pollMs).toBe(1000);
    expect(parsed.importItemWorker.batchSize).toBe(10);
    expect(parsed.importItemWorker.leaseMs).toBe(15 * 60_000);
    expect(parsed.userPostProcessWorker.coalesceQuietMs).toBe(3_000);
    expect(parsed.userPostProcessWorker.coalesceMaxWaitMs).toBe(15_000);
    expect(parsed.analyze.recomputeWindowDays).toBe(7);
    expect(parsed.activityAiReview.lockTimeoutMs).toBe(15 * 60_000);
    expect(parsed.userDataExportWorker.retentionDays).toBe(7);
  });

  it('preserves blank-string fallbacks for nightly start hour, jitter, and coalesce windows while allowing explicit 0', () => {
    setEnv({
      THIRD_PARTY_SCHEDULER_START_HOUR_LOCAL: '',
      ACTIVITY_RECOMPUTE_NIGHTLY_START_HOUR: '   ',
      ACTIVITY_RECOMPUTE_NIGHTLY_JITTER_MINUTES: '',
      USER_POST_PROCESS_COALESCE_QUIET_MS: '',
    });
    const blankParsed = config();
    expect(blankParsed.thirdPartyScheduler.startHourLocal).toBe(2);
    expect(blankParsed.activityRecomputePolicy.nightlyStartHour).toBe(2);
    expect(blankParsed.activityRecomputePolicy.nightlyJitterMinutes).toBe(60);
    expect(blankParsed.userPostProcessWorker.coalesceQuietMs).toBe(3_000);

    setEnv({
      THIRD_PARTY_SCHEDULER_START_HOUR_LOCAL: '0',
      ACTIVITY_RECOMPUTE_NIGHTLY_START_HOUR: '0',
      ACTIVITY_RECOMPUTE_NIGHTLY_JITTER_MINUTES: '0',
      USER_POST_PROCESS_COALESCE_QUIET_MS: '0',
    });
    const zeroParsed = config();
    expect(zeroParsed.thirdPartyScheduler.startHourLocal).toBe(0);
    expect(zeroParsed.activityRecomputePolicy.nightlyStartHour).toBe(0);
    expect(zeroParsed.activityRecomputePolicy.nightlyJitterMinutes).toBe(0);
    expect(zeroParsed.userPostProcessWorker.coalesceQuietMs).toBe(0);

    setEnv({
      ACTIVITY_RECOMPUTE_NIGHTLY_JITTER_MINUTES: 'Infinity',
    });
    expect(config().activityRecomputePolicy.nightlyJitterMinutes).toBe(60);
  });

  it('does not switch activity map thumbnail provider to local when SELF_HOST_MODE=false', () => {
    setEnv({
      ACTIVITY_MAP_THUMB_PROVIDER: undefined,
      SELF_HOST_MODE: 'false',
      DEPLOYMENT_MODE: undefined,
    });
    expect(config().activityMapThumbWorker.provider).toBe('mapbox');

    setEnv({ SELF_HOST_MODE: 'core-local' });
    expect(config().activityMapThumbWorker.provider).toBe('local');
  });
});
