import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import pg from "pg";
import { runCoreMigrations } from "./core-migration-runner.mjs";

const { Client } = pg;

async function withPglite(run) {
  const root = await mkdtemp(join(tmpdir(), "trainingload-core-migration-"));
  const db = await PGlite.create(`file://${root}`);
  const socket = new PGLiteSocketServer({
    db,
    host: "127.0.0.1",
    port: 0,
    maxConnections: 4,
  });
  await socket.start();
  try {
    await run(`postgresql://postgres@${socket.getServerConn()}/postgres`);
  } finally {
    await socket.stop();
    await db.close();
    await rm(root, { recursive: true, force: true });
  }
}

async function query(databaseUrl, sql, params = []) {
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    return await client.query(sql, params);
  } finally {
    await client.end();
  }
}

async function createLegacyMigrationHead(
  databaseUrl,
  {
    complete = true,
    head = "20261021090000_add_subscription_access_grant_type",
  } = {},
) {
  assert.match(head, /^\d{14}_[a-z0-9_]+$/);
  await query(
    databaseUrl,
    `
      CREATE TABLE "_prisma_migrations" (
        "migration_name" text PRIMARY KEY,
        "finished_at" timestamptz,
        "rolled_back_at" timestamptz
      );
      INSERT INTO "_prisma_migrations" ("migration_name", "finished_at")
      VALUES ('${head}', now());
      CREATE TABLE "t_user" ("id" text PRIMARY KEY);
    `,
  );
  if (!complete) return;
  await query(
    databaseUrl,
    `
      CREATE TABLE "t_activity" ("id" integer PRIMARY KEY);
      CREATE TABLE "t_plan" ("id" text PRIMARY KEY);
      CREATE TABLE "t_self_host_instance" (
        "id" text PRIMARY KEY,
        "ai_provider" text,
        "ai_base_url" text,
        "ai_flash_model" text,
        "ai_pro_model" text,
        "ai_api_key_encrypted" text,
        "ai_config_updated_at" timestamp(3)
      );
      CREATE TYPE "enum_ai_usage_kind" AS ENUM ('COACH_CHAT', 'OTHER');
      CREATE TYPE "enum_ai_model_tier" AS ENUM ('FLASH', 'PRO');
      CREATE TABLE "t_ai_usage_event" (
        "id" text PRIMARY KEY,
        "created_at" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "user_id" text,
        "action_id" text,
        "kind" "enum_ai_usage_kind" NOT NULL,
        "model_tier" "enum_ai_model_tier"
      );
      INSERT INTO "t_user" ("id") VALUES ('legacy-user');
      INSERT INTO "t_self_host_instance" (
        "id", "ai_provider", "ai_base_url", "ai_flash_model", "ai_pro_model"
      ) VALUES (
        '1', 'openai-compatible', 'https://ai.invalid/v1', 'legacy-default', 'legacy-reasoning'
      );
      INSERT INTO "t_ai_usage_event" (
        "id", "user_id", "action_id", "kind", "model_tier"
      ) VALUES (
        'legacy-usage', 'legacy-user', 'legacy-action', 'COACH_CHAT', 'PRO'
      );
    `,
  );
}

test("PGlite applies the Core baseline exactly once and serializes concurrent startup", async () => {
  await withPglite(async (databaseUrl) => {
    const [first, second] = await Promise.all([
      runCoreMigrations({ databaseUrl, dialect: "pglite" }),
      runCoreMigrations({ databaseUrl, dialect: "pglite" }),
    ]);
    assert.equal(first.ok, true);
    assert.equal(second.ok, true);
    const ledger = await query(
      databaseUrl,
      'SELECT "id", "source" FROM "_trainingload_core_migrations" ORDER BY "id"',
    );
    assert.deepEqual(ledger.rows, [
      { id: "0001_core_baseline", source: "baseline" },
      { id: "0002_neutral_ai_operations", source: "baseline" },
      { id: "0003_self_host_ai_configuration", source: "baseline" },
      { id: "0004_core_ai_usage_compatibility", source: "baseline" },
      { id: "0005_self_host_ai_model_metadata", source: "baseline" },
      {
        id: "0006_self_host_operation_analytics_consent",
        source: "baseline",
      },
      { id: "0007_single_owner", source: "baseline" },
      { id: "0008_core_domain_invariants", source: "baseline" },
      { id: "0009_core_preference_defaults", source: "baseline" },
      { id: "0010_background_coach_runs", source: "baseline" },
      { id: "0011_background_coach_task_kinds", source: "baseline" },
      { id: "0012_today_suggestion_action_loop", source: "baseline" },
      { id: "0013_better_auth_jwks_metadata", source: "baseline" },
      { id: "0014_better_auth_oauth_provider_17", source: "baseline" },
      { id: "0015_fit_strength_sets", source: "baseline" },
      { id: "0016_chronological_fitness_replay", source: "baseline" },
      { id: "0017_activity_data_migration", source: "baseline" },
      { id: "0018_activity_sport_catalog", source: "baseline" },
      { id: "0019_workout_step_annotations", source: "baseline" },
      { id: "0020_saved_routes", source: "baseline" },
      { id: "0021_health_observations", source: "baseline" },
      { id: "0022_personal_integrations", source: "baseline" },
      {
        id: "0023_external_provider_connection_region",
        source: "baseline",
      },
      { id: "0024_activity_analysis_segments", source: "baseline" },
      { id: "0025_vdot_forecast_snapshot", source: "baseline" },
      { id: "0026_athlete_state_updates", source: "baseline" },
      { id: "0027_scope_fitness_setting_evidence", source: "baseline" },
      { id: "0028_user_scoped_activity_identity", source: "baseline" },
      { id: "0029_provider_authorization_revision", source: "baseline" },
      { id: "0030_independent_workout_activity_links", source: "baseline" },
      { id: "0031_workout_matching_review", source: "baseline" },
      { id: "0032_import_source_revision_handoff", source: "baseline" },
      { id: "0033_today_suggestion_generation", source: "baseline" },
      { id: "0034_coach_fact_scope", source: "baseline" },
      { id: "0035_coach_context_timezone", source: "baseline" },
      { id: "0036_health_daily_fact_revisions", source: "baseline" },
      { id: "0037_plan_start_conversation", source: "baseline" },
      { id: "0038_plan_schedule", source: "baseline" },
      { id: "0039_rolling_plan", source: "baseline" },
      { id: "0040_calendar_adjustments", source: "baseline" },
      { id: "0041_independent_workout_creation", source: "baseline" },
      { id: "0042_independent_workout_drafts", source: "baseline" },
      { id: "0043_coach_plan_validation_rejections", source: "baseline" },
      { id: "0044_import_item_utc_availability", source: "baseline" },
      { id: "0045_coach_cycle_review_queue", source: "baseline" },
      { id: "0046_fixed_plan_completion", source: "baseline" },
      { id: "0047_coach_mutation_invocation", source: "baseline" },
      { id: "0048_plan_workout_change_revision", source: "baseline" },
      { id: "0049_personal_oauth_refresh_claim", source: "baseline" },
      { id: "0050_calendar_working_draft", source: "baseline" },
      { id: "0051_calendar_week_start", source: "baseline" },
      { id: "0052_sport_type_strength_enum", source: "baseline" },
      { id: "0053_sport_type_strength_backfill", source: "baseline" },
      { id: "0054_strength_exercise_library", source: "baseline" },
      { id: "0055_single_primary_plan", source: "baseline" },
      { id: "0056_home_workbench_layout", source: "baseline" },
      { id: "0057_calendar_day_markers_and_workout_comments", source: "baseline" },
      { id: "0058_athlete_memory_document", source: "baseline" },
      { id: "0059_athlete_memory_english_headings", source: "baseline" },
      {
        id: "0060_fk_indexes_orphan_backfill_and_retired_tables",
        source: "baseline",
      },
      {
        id: "0061_external_plan_sync_state_and_mapping_fields",
        source: "baseline",
      },
      {
        id: "0062_plan_workout_pool_length",
        source: "baseline",
      },
      {
        id: "0063_user_swim_pool_settings",
        source: "baseline",
      },
      {
        id: "0064_memory_extraction_job_lease_index",
        source: "baseline",
      },
      {
        id: "0065_athlete_domain_change_log",
        source: "baseline",
      },
      {
        id: "0066_plan_workout_origin",
        source: "baseline",
      },
      {
        id: "0067_plan_workout_origin_trainingloadai",
        source: "baseline",
      },
      {
        id: "0068_plan_workout_source_provider_and_third_party_revision_guard",
        source: "baseline",
      },
      {
        id: "0069_intervals_icu_body_fat_and_calendar_external_refs",
        source: "baseline",
      },
      {
        id: "0070_local_mcp_core",
        source: "baseline",
      },
      {
        id: "0071_activity_title_source_and_original_title",
        source: "baseline",
      },
      {
        id: "0072_today_suggestion_proactive_unread",
        source: "baseline",
      },
      {
        id: "0073_user_location_context",
        source: "baseline",
      },
      {
        id: "0074_strength_superset_and_dual_record_fusion",
        source: "baseline",
      },
    ]);
    const relation = await query(
      databaseUrl,
      "SELECT to_regclass('public.t_user')::text AS relation",
    );
    assert.equal(relation.rows[0]?.relation, "t_user");
    const categories = await query(databaseUrl, 'SELECT unnest(enum_range(NULL::"enum_setting_category"))::text AS category');
    assert.ok(categories.rows.some(row => row.category === "STRENGTH_EXERCISE_LIBRARY"));
    assert.ok(categories.rows.some(row => row.category === "SWIM_POOL_LENGTH"));
    assert.ok(categories.rows.some(row => row.category === "SWIM_POOL_LENGTH_UNIT"));
    assert.equal(
      (await query(databaseUrl, 'SELECT COUNT(*)::int AS count FROM "t_enum"'))
        .rows[0].count,
      9,
    );
    const operationRelation = await query(
      databaseUrl,
      "SELECT to_regclass('public.t_ai_operation')::text AS relation",
    );
    assert.equal(operationRelation.rows[0]?.relation, "t_ai_operation");
    const jwksColumns = await query(
      databaseUrl,
      `SELECT "column_name" FROM information_schema.columns WHERE "table_schema" = 'public' AND "table_name" = 't_jwks' ORDER BY "column_name"`,
    );
    assert.deepEqual(
      jwksColumns.rows.map((row) => row.column_name),
      [
        "alg",
        "created_at",
        "crv",
        "expires_at",
        "id",
        "private_key",
        "public_key",
      ],
    );
    const oauthResourceRelation = await query(
      databaseUrl,
      "SELECT to_regclass('public.t_oauth_resource')::text AS relation",
    );
    assert.equal(oauthResourceRelation.rows[0]?.relation, "t_oauth_resource");
    const workoutOrigins = await query(
      databaseUrl,
      'SELECT unnest(enum_range(NULL::"enum_plan_workout_origin"))::text AS origin',
    );
    assert.deepEqual(
      workoutOrigins.rows.map((row) => row.origin),
      ["TRAININGLOADAI", "EXTERNAL_AI", "THIRD_PARTY"],
    );
    const originColumn = await query(
      databaseUrl,
      `SELECT "column_default", "is_nullable" FROM information_schema.columns WHERE "table_schema" = 'public' AND "table_name" = 't_plan_workout' AND "column_name" = 'origin'`,
    );
    assert.equal(originColumn.rows.length, 1);
    assert.equal(originColumn.rows[0]?.is_nullable, "NO");
    assert.match(String(originColumn.rows[0]?.column_default ?? ""), /TRAININGLOADAI/);
    const sourceProviderColumn = await query(
      databaseUrl,
      `SELECT "udt_name", "is_nullable" FROM information_schema.columns WHERE "table_schema" = 'public' AND "table_name" = 't_plan_workout' AND "column_name" = 'source_provider'`,
    );
    assert.equal(sourceProviderColumn.rows.length, 1);
    assert.equal(sourceProviderColumn.rows[0]?.is_nullable, "YES");
    assert.equal(sourceProviderColumn.rows[0]?.udt_name, "enum_third_party_provider");
    const healthMetrics = await query(
      databaseUrl,
      'SELECT unnest(enum_range(NULL::"enum_health_metric_type"))::text AS metric',
    );
    assert.ok(healthMetrics.rows.some((row) => row.metric === "BODY_FAT_PERCENT"));
    const externalRefColumns = await query(
      databaseUrl,
      `SELECT "table_name", "column_name", "udt_name", "is_nullable"
       FROM information_schema.columns
       WHERE "table_schema" = 'public'
         AND "table_name" IN ('t_competition_event', 't_calendar_day_marker')
         AND "column_name" IN ('external_provider', 'external_event_id')
       ORDER BY "table_name", "column_name"`,
    );
    assert.deepEqual(externalRefColumns.rows, [
      {
        table_name: "t_calendar_day_marker",
        column_name: "external_event_id",
        udt_name: "text",
        is_nullable: "YES",
      },
      {
        table_name: "t_calendar_day_marker",
        column_name: "external_provider",
        udt_name: "enum_third_party_provider",
        is_nullable: "YES",
      },
      {
        table_name: "t_competition_event",
        column_name: "external_event_id",
        udt_name: "text",
        is_nullable: "YES",
      },
      {
        table_name: "t_competition_event",
        column_name: "external_provider",
        udt_name: "enum_third_party_provider",
        is_nullable: "YES",
      },
    ]);
    const titleSources = await query(
      databaseUrl,
      'SELECT unnest(enum_range(NULL::"enum_activity_title_source"))::text AS source',
    );
    assert.deepEqual(
      titleSources.rows.map((row) => row.source),
      ["AUTO", "PROVIDER_DEFAULT", "PROVIDER_CUSTOM", "USER_CUSTOM"],
    );
    const activityTitleColumns = await query(
      databaseUrl,
      `SELECT "column_name", "udt_name", "is_nullable"
       FROM information_schema.columns
       WHERE "table_schema" = 'public'
         AND "table_name" = 't_activity'
         AND "column_name" IN ('title_source', 'original_title')
       ORDER BY "column_name"`,
    );
    assert.deepEqual(activityTitleColumns.rows, [
      {
        column_name: "original_title",
        udt_name: "text",
        is_nullable: "YES",
      },
      {
        column_name: "title_source",
        udt_name: "enum_activity_title_source",
        is_nullable: "YES",
      },
    ]);
  });
});

test("0068 blocks outbound_revision bumps for THIRD_PARTY workouts and third-party import sources while preserving TRAININGLOADAI and EXTERNAL_AI", async () => {
  await withPglite(async (databaseUrl) => {
    await runCoreMigrations({ databaseUrl, dialect: "pglite" });
    await query(
      databaseUrl,
      `INSERT INTO t_user(id,name,email,email_verified,created_at,updated_at) VALUES
        ('u-rev','Rev','rev@example.test',true,now(),now());
       INSERT INTO t_plan(id,created_at,updated_at,user_id,title,source_type,status,planning_mode,start_date,activated_at) VALUES
        ('p-rev',now(),now(),'u-rev','Primary','AI','ACTIVE','ROLLING','2026-12-01'::date,now());`,
    );

    const readRev = async () => {
      const res = await query(
        databaseUrl,
        `SELECT revision::int AS revision, outbound_revision::int AS outbound_revision FROM t_plan_workout_change_revision WHERE user_id = 'u-rev'`,
      );
      return res.rows[0] ?? { revision: 0, outbound_revision: 0 };
    };

    const baseline = await readRev();

    // 1. Insert THIRD_PARTY workout (even without explicit change_source): revision++, outbound_revision unchanged.
    await query(
      databaseUrl,
      `INSERT INTO t_plan_workout(id,created_at,updated_at,user_id,plan_id,day_offset,session_index,scheduled_date,sport_type,text,status,origin,source_provider)
       VALUES ('w-tp',now(),now(),'u-rev','p-rev',1,1,'2026-12-02'::date,'RUN','Easy 30m','PLANNED','THIRD_PARTY','intervals_icu')`,
    );
    const afterTpInsert = await readRev();
    assert.equal(afterTpInsert.outbound_revision, baseline.outbound_revision);
    assert.ok(afterTpInsert.revision > baseline.revision);

    // 2. Update & delete THIRD_PARTY workout: revision++, outbound_revision still unchanged.
    await query(
      databaseUrl,
      `UPDATE t_plan_workout SET name = 'Updated TP' WHERE id = 'w-tp'`,
    );
    await query(databaseUrl, `DELETE FROM t_plan_workout WHERE id = 'w-tp'`);
    const afterTpDelete = await readRev();
    assert.equal(afterTpDelete.outbound_revision, baseline.outbound_revision);
    assert.ok(afterTpDelete.revision > afterTpInsert.revision);

    // 3. Insert TRAININGLOADAI workout under third_party_plan_import / external_import source: outbound_revision stays unchanged.
    await query(
      databaseUrl,
      `BEGIN;
       SELECT set_config('trainingload.plan_workout_change_source', 'third_party_plan_import', true);
       INSERT INTO t_plan_workout(id,created_at,updated_at,user_id,plan_id,day_offset,session_index,scheduled_date,sport_type,text,status,origin)
       VALUES ('w-imp',now(),now(),'u-rev','p-rev',2,1,'2026-12-03'::date,'RUN','Imported','PLANNED','TRAININGLOADAI');
       COMMIT;`,
    );
    assert.equal((await readRev()).outbound_revision, baseline.outbound_revision);

    await query(
      databaseUrl,
      `BEGIN;
       SELECT set_config('trainingload.plan_workout_change_source', 'external_import', true);
       UPDATE t_plan_workout SET name = 'Imp 2' WHERE id = 'w-imp';
       COMMIT;`,
    );
    assert.equal((await readRev()).outbound_revision, baseline.outbound_revision);

    // 4. Normal TRAININGLOADAI and EXTERNAL_AI inserts MUST still increment outbound_revision.
    await query(
      databaseUrl,
      `INSERT INTO t_plan_workout(id,created_at,updated_at,user_id,plan_id,day_offset,session_index,scheduled_date,sport_type,text,status,origin)
       VALUES ('w-tl',now(),now(),'u-rev','p-rev',3,1,'2026-12-04'::date,'RUN','Tempo','PLANNED','TRAININGLOADAI')`,
    );
    assert.equal((await readRev()).outbound_revision, baseline.outbound_revision + 1);

    await query(
      databaseUrl,
      `INSERT INTO t_plan_workout(id,created_at,updated_at,user_id,plan_id,day_offset,session_index,scheduled_date,sport_type,text,status,origin)
       VALUES ('w-ai',now(),now(),'u-rev','p-rev',4,1,'2026-12-05'::date,'RUN','AI Easy','PLANNED','EXTERNAL_AI')`,
    );
    assert.equal((await readRev()).outbound_revision, baseline.outbound_revision + 2);
  });
});

test("personal jobs enforce single-connection execution, idempotency and disconnect cleanup", async () => {
  await withPglite(async (databaseUrl) => {
    await runCoreMigrations({ databaseUrl, dialect: "pglite" });
    await query(
      databaseUrl,
      `INSERT INTO t_user(id,name,email,email_verified,created_at,updated_at) VALUES ('personal-owner','Fixture','fixture@example.test',true,now(),now())`,
    );
    await query(
      databaseUrl,
      `INSERT INTO t_external_provider_connection(id,user_id,provider,credential_ciphertext,updated_at) VALUES ('personal-connection','personal-owner','garmin','fixture-ciphertext',now())`,
    );
    await query(
      databaseUrl,
      `INSERT INTO t_personal_provider_job(id,connection_id,request_id,kind,status,payload,updated_at) VALUES ('one','personal-connection','request-one','SYNC','RUNNING','{}',now())`,
    );
    await assert.rejects(
      query(
        databaseUrl,
        `INSERT INTO t_personal_provider_job(id,connection_id,request_id,kind,status,payload,updated_at) VALUES ('two','personal-connection','request-two','SYNC','RUNNING','{}',now())`,
      ),
      (error) => error.code === "23505",
    );
    await query(
      databaseUrl,
      `UPDATE t_personal_provider_job SET status='SUCCEEDED' WHERE id='one'`,
    );
    await query(
      databaseUrl,
      `INSERT INTO t_personal_provider_job(id,connection_id,request_id,kind,status,payload,updated_at) VALUES ('two','personal-connection','request-two','SYNC','RUNNING','{}',now())`,
    );
    await assert.rejects(
      query(
        databaseUrl,
        `INSERT INTO t_personal_provider_job(id,connection_id,request_id,kind,status,payload,updated_at) VALUES ('three','personal-connection','request-one','SYNC','QUEUED','{}',now())`,
      ),
      (error) => error.code === "23505",
    );
    await query(
      databaseUrl,
      `INSERT INTO t_personal_provider_job(id,connection_id,request_id,dedup_key,kind,status,payload,updated_at) VALUES ('delivery-one','personal-connection','click-one','same-content','WRITE','PREVIEW','{}',now())`,
    );
    await assert.rejects(
      query(
        databaseUrl,
        `INSERT INTO t_personal_provider_job(id,connection_id,request_id,dedup_key,kind,status,payload,updated_at) VALUES ('delivery-two','personal-connection','click-two','same-content','WRITE','PREVIEW','{}',now())`,
      ),
      (error) => error.code === "23505",
    );
    const due = await query(
      databaseUrl,
      `WITH zone AS MATERIALIZED (SELECT set_config('TimeZone','Asia/Shanghai',true)), inserted AS (INSERT INTO t_personal_provider_job(id,connection_id,request_id,kind,status,payload,updated_at) SELECT 'utc-default','personal-connection','utc-default','SYNC','QUEUED','{}',now() AT TIME ZONE 'UTC' FROM zone RETURNING next_attempt_at) SELECT next_attempt_at <= (now() AT TIME ZONE 'UTC') + interval '1 second' AS due FROM inserted`,
    );
    assert.equal(due.rows[0].due, true);
    await query(
      databaseUrl,
      `DELETE FROM t_external_provider_connection WHERE id='personal-connection'`,
    );
    assert.equal(
      (
        await query(
          databaseUrl,
          `SELECT count(*)::int AS count FROM t_personal_provider_job`,
        )
      ).rows[0].count,
      0,
    );
  });
});

test("PGlite rejects an unknown non-empty lineage with a stable error code", async () => {
  await withPglite(async (databaseUrl) => {
    await query(
      databaseUrl,
      'CREATE TABLE "unexpected_legacy_table" ("id" text PRIMARY KEY)',
    );
    await assert.rejects(
      runCoreMigrations({ databaseUrl, dialect: "pglite" }),
      (error) => error?.code === "CORE_MIGRATION_UNKNOWN_LEGACY_LINEAGE",
    );
  });
});

test("PGlite rejects a changed applied checksum with a stable error code", async () => {
  await withPglite(async (databaseUrl) => {
    await runCoreMigrations({ databaseUrl, dialect: "pglite" });
    await query(
      databaseUrl,
      'UPDATE "_trainingload_core_migrations" SET "sha256" = $1 WHERE "id" = $2',
      ["invalid", "0001_core_baseline"],
    );
    await assert.rejects(
      runCoreMigrations({ databaseUrl, dialect: "pglite" }),
      (error) => error?.code === "CORE_MIGRATION_CHECKSUM_MISMATCH",
    );
  });
});

test("PGlite refuses the former self-host AI configuration production head", async () => {
  await withPglite(async (databaseUrl) => {
    await createLegacyMigrationHead(databaseUrl, {
      head: "20261019090000_self_host_ai_configuration",
    });
    await assert.rejects(
      runCoreMigrations({ databaseUrl, dialect: "pglite" }),
      (error) => error.code === "CORE_MIGRATION_UNKNOWN_LEGACY_LINEAGE",
    );
  });
});

test("PGlite refuses a Managed migration head without mutating its data", async () => {
  await withPglite(async (databaseUrl) => {
    await createLegacyMigrationHead(databaseUrl);
    await assert.rejects(
      runCoreMigrations({ databaseUrl, dialect: "pglite" }),
      (error) => error.code === "CORE_MIGRATION_UNKNOWN_LEGACY_LINEAGE",
    );
    const usage = await query(
      databaseUrl,
      'SELECT "id" FROM "t_ai_usage_event" WHERE "id" = $1',
      ["legacy-usage"],
    );
    assert.equal(usage.rows.length, 1);
    const ledger = await query(
      databaseUrl,
      "SELECT to_regclass('public._trainingload_core_migrations') AS ledger",
    );
    assert.equal(ledger.rows[0].ledger, null);
  });
});

test("PGlite rejects a partial Managed structure", async () => {
  await withPglite(async (databaseUrl) => {
    await createLegacyMigrationHead(databaseUrl, { complete: false });
    await assert.rejects(
      runCoreMigrations({ databaseUrl, dialect: "pglite" }),
      (error) => error?.code === "CORE_MIGRATION_UNKNOWN_LEGACY_LINEAGE",
    );
  });
});

test("PGlite rejects a second user at the database boundary", async () => {
  await withPglite(async (databaseUrl) => {
    await runCoreMigrations({ databaseUrl, dialect: "pglite" });
    const insert = `INSERT INTO "t_user" ("id", "name", "email", "email_verified", "created_at", "updated_at") VALUES ($1, 'Owner', $2, true, now(), now())`;
    await query(databaseUrl, insert, ["owner-1", "one@self-host.invalid"]);
    await assert.rejects(
      query(databaseUrl, insert, ["owner-2", "two@self-host.invalid"]),
      (error) =>
        error.code === "23505" &&
        error.constraint === "t_user_single_owner_key",
    );
    assert.equal(
      (await query(databaseUrl, 'SELECT count(*)::int AS count FROM "t_user"'))
        .rows[0].count,
      1,
    );
  });
});

test("Core empty install contains sports, import mappings and live fitness revision triggers", async () => {
  await withPglite(async (databaseUrl) => {
    await runCoreMigrations({ databaseUrl, dialect: "pglite" });
    assert.equal(
      (
        await query(
          databaseUrl,
          "SELECT count(*)::int AS n FROM t_sport_definition",
        )
      ).rows[0].n,
      27,
    );
    assert.deepEqual(
      (
        await query(
          databaseUrl,
          "SELECT family::text, is_default_for_family FROM t_sport_definition WHERE code='STRENGTH_TRAINING'",
        )
      ).rows[0],
      { family: "STRENGTH", is_default_for_family: true },
    );
    const mapping = await query(
      databaseUrl,
      "SELECT count(*)::int AS n FROM t_provider_sport_mapping WHERE provider='upload'",
    );
    assert.ok(mapping.rows[0].n > 0);
    const replaySchema = await query(
      databaseUrl,
      `SELECT
        to_regclass('public.t_activity_analysis_lease')::text AS lease,
        to_regclass('public.t_user_fitness_metric_projection_audit')::text AS audit,
        EXISTS (
          SELECT 1 FROM pg_trigger
          WHERE tgrelid = 'public.t_user_auto_update_config'::regclass
            AND tgname = 'fitness_revision'
            AND NOT tgisinternal
        ) AS auto_update_fenced`,
    );
    assert.deepEqual(replaySchema.rows[0], {
      lease: "t_activity_analysis_lease",
      audit: "t_user_fitness_metric_projection_audit",
      auto_update_fenced: true,
    });
    await query(
      databaseUrl,
      `INSERT INTO t_user (id,name,email,email_verified,created_at,updated_at) VALUES ('owner','Owner','owner@self-host.invalid',true,now(),now());
      INSERT INTO t_activity (updated_at,hash_id,user_id,activity_name) VALUES (now(),'training-fixture','owner','Training');`,
    );
    await query(
      databaseUrl,
      `INSERT INTO t_user_setting (id,user_id,category,value,updated_at)
      VALUES ('calendar-week','owner','CALENDAR_WEEK_START','sunday',now())`,
    );
    assert.equal(
      (
        await query(
          databaseUrl,
          "SELECT value FROM t_user_setting WHERE id='calendar-week'",
        )
      ).rows[0].value,
      "sunday",
    );
    const before = (
      await query(
        databaseUrl,
        "SELECT revision FROM t_fitness_evidence_revision WHERE user_id='owner'",
      )
    ).rows[0].revision;
    await query(
      databaseUrl,
      "UPDATE t_activity SET activity_name='Updated' WHERE hash_id='training-fixture'",
    );
    const after = (
      await query(
        databaseUrl,
        "SELECT revision FROM t_fitness_evidence_revision WHERE user_id='owner'",
      )
    ).rows[0].revision;
    assert.equal(BigInt(after), BigInt(before) + 1n);
    await assert.rejects(
      query(
        databaseUrl,
        `INSERT INTO t_self_host_instance (id,state,bootstrap_token_hash,bootstrap_token_expires_at,updated_at)
      VALUES (2,'PENDING','test-hash',now(),now())`,
      ),
      (error) => error.code === "23514",
    );
  });
});

test("0060 backfills orphan workouts, creates all 22 FK indexes, drops retired tables, and is idempotent", async () => {
  const { readFile } = await import("node:fs/promises");
  const migration0060Sql = await readFile(
    new URL(
      "../migrations/0060_fk_indexes_orphan_backfill_and_retired_tables/migration.sql",
      import.meta.url,
    ),
    "utf8",
  );
  await withPglite(async (databaseUrl) => {
    await runCoreMigrations({ databaseUrl, dialect: "pglite" });

    // 1. Verify all 22 Public foreign-key indexes exist.
    const expectedIndexes = [
      "t_user_best_metric_activity_id_idx",
      "t_user_best_tt_activity_id_idx",
      "t_import_item_job_activity_id_idx",
      "t_import_item_job_source_object_id_idx",
      "t_activity_source_batch_job_id_idx",
      "t_activity_source_source_object_id_idx",
      "t_activity_source_canonical_snapshot_id_idx",
      "t_canonical_activity_snapshot_source_object_id_idx",
      "t_plan_workout_moved_from_workout_id_idx",
      "t_plan_calendar_draft_plan_id_idx",
      "t_coach_decision_superseded_by_decision_id_idx",
      "t_notification_digest_id_idx",
      "t_user_sessions_user_id_idx",
      "t_user_accounts_user_id_idx",
      "t_import_event_log_user_id_idx",
      "t_external_oauth_state_user_id_idx",
      "t_activity_data_migration_user_id_idx",
      "t_fitness_calculation_task_id_idx",
      "t_coach_commit_parent_commit_id_idx",
      "t_plan_template_preview_created_plan_id_idx",
      "t_provider_sport_mapping_sport_code_idx",
      "t_saved_route_version_sport_code_idx",
    ];
    const indexRows = await query(
      databaseUrl,
      "SELECT indexname FROM pg_indexes WHERE schemaname = 'public'",
    );
    const presentIndexes = new Set(indexRows.rows.map((row) => row.indexname));
    for (const indexName of expectedIndexes) {
      assert.ok(presentIndexes.has(indexName), `Missing FK index ${indexName}`);
    }

    // 2. Only baseline tables are eligible for removal in 0060.
    for (const dropped of [
      "t_activity_merge_audit",
      "t_review_digest_trend_point",
      "t_review_digest_warning",
    ]) {
      const reg = await query(
        databaseUrl,
        `SELECT to_regclass('public.${dropped}')::text AS rel`,
      );
      assert.equal(reg.rows[0]?.rel, null, `Expected ${dropped} to be dropped`);
    }
    for (const preserved of [
      // Tables introduced in 1.3.0 must survive the 1.4.0 upgrade.
      "t_plan_fixed_completion_policy",
      "t_coach_cycle_review_job",
      "t_coach_plan_validation_rejection",
      "t_independent_workout_draft",
      "t_ai_coach_session",
      "t_ai_coach_message",
      "t_coach_run",
      "t_activity",
      "t_plan",
      "t_plan_workout",
      "t_athlete_memory_document",
      "t_health_daily_fact_revision",
      "t_calendar_day_marker",
      "t_competition_event",
      "t_ai_today_suggestion",
    ]) {
      const reg = await query(
        databaseUrl,
        `SELECT to_regclass('public.${preserved}')::text AS rel`,
      );
      assert.equal(
        reg.rows[0]?.rel,
        preserved,
        `Expected ${preserved} to be preserved`,
      );
    }

    // 3a. Single-owner user with an existing primary plan + colliding orphan workout + SKIPPED/MOVED workouts.
    await query(
      databaseUrl,
      `INSERT INTO t_user(id,name,email,email_verified,created_at,updated_at) VALUES
        ('u-has-plan','HasPlan','hasplan@example.test',true,now(),now());
      INSERT INTO t_plan(id,created_at,updated_at,user_id,title,source_type,status,planning_mode,start_date,activated_at)
        VALUES ('p-existing',now(),now(),'u-has-plan','Primary','AI','ACTIVE','ROLLING','2026-12-01'::date,now());
      INSERT INTO t_activity(id,updated_at,hash_id,user_id,activity_name)
        VALUES (9001,now(),'act-9001','u-has-plan','Easy Run');
      INSERT INTO t_plan_workout(id,created_at,updated_at,user_id,plan_id,day_offset,session_index,scheduled_date,sport_type,text,status) VALUES
        ('w-existing',now(),now(),'u-has-plan','p-existing',2,1,'2026-12-03'::date,'RUN','Easy 30m','PLANNED'),
        ('w-orphan-collide',now(),now(),'u-has-plan',NULL,0,1,'2026-12-03'::date,'RUN','Orphan run','PLANNED'),
        ('w-skipped-linked',now(),now(),'u-has-plan','p-existing',3,1,'2026-12-04'::date,'RUN','Linked skipped','SKIPPED'),
        ('w-skipped-unlinked',now(),now(),'u-has-plan','p-existing',4,1,'2026-12-05'::date,'RUN','Unlinked skipped','SKIPPED'),
        ('w-moved-unlinked',now(),now(),'u-has-plan','p-existing',5,1,'2026-12-06'::date,'RUN','Unlinked moved','MOVED');
      INSERT INTO t_plan_workout_activity_link(id,plan_id,plan_workout_id,activity_id,source,role)
        VALUES
          ('lnk-orphan',NULL,'w-orphan-collide',9001,'MANUAL','SECONDARY'),
          ('lnk-skipped','p-existing','w-skipped-linked',9001,'MANUAL','PRIMARY');`,
    );

    // Re-running 0060 SQL twice must succeed cleanly and backfill everything idempotently.
    await query(databaseUrl, migration0060Sql);
    await query(databaseUrl, migration0060Sql);

    const remainingOrphans = await query(
      databaseUrl,
      "SELECT COUNT(*)::int AS c FROM t_plan_workout WHERE plan_id IS NULL",
    );
    assert.equal(remainingOrphans.rows[0].c, 0);

    const collideRow = await query(
      databaseUrl,
      "SELECT plan_id, day_offset, session_index FROM t_plan_workout WHERE id = 'w-orphan-collide'",
    );
    assert.deepEqual(collideRow.rows[0], {
      plan_id: "p-existing",
      day_offset: 2,
      session_index: 2,
    });

    const orphanLink = await query(
      databaseUrl,
      "SELECT plan_id FROM t_plan_workout_activity_link WHERE id = 'lnk-orphan'",
    );
    assert.equal(orphanLink.rows[0].plan_id, "p-existing");

    const normalizedStatuses = await query(
      databaseUrl,
      "SELECT id, status FROM t_plan_workout WHERE id IN ('w-skipped-linked','w-skipped-unlinked','w-moved-unlinked') ORDER BY id",
    );
    assert.deepEqual(normalizedStatuses.rows, [
      { id: "w-skipped-linked", status: "DONE" },
    ]);
  });

  // 3b. Single-owner user with orphan workout and NO primary plan yet gets an ACTIVE primary plan created automatically.
  await withPglite(async (databaseUrl) => {
    await runCoreMigrations({ databaseUrl, dialect: "pglite" });
    await query(
      databaseUrl,
      `INSERT INTO t_user(id,name,email,email_verified,created_at,updated_at) VALUES
        ('u-no-plan','NoPlan','noplan@example.test',true,now(),now());
      INSERT INTO t_plan_workout(id,created_at,updated_at,user_id,plan_id,day_offset,session_index,scheduled_date,sport_type,text,status) VALUES
        ('w-orphan-noplan',now(),now(),'u-no-plan',NULL,0,1,'2026-12-05'::date,'RUN','Orphan no plan','PLANNED');`,
    );
    await query(databaseUrl, migration0060Sql);
    await query(databaseUrl, migration0060Sql);
    const noPlanRow = await query(
      databaseUrl,
      "SELECT w.plan_id, w.day_offset, p.status FROM t_plan_workout w JOIN t_plan p ON p.id = w.plan_id WHERE w.id = 'w-orphan-noplan'",
    );
    assert.equal(noPlanRow.rows[0].status, "ACTIVE");
    assert.equal(noPlanRow.rows[0].day_offset, 0);
  });
});

test("0061 creates t_external_plan_sync_state, enforces lease pair CHECK, and idempotently backfills mapping dates/scheduleIds", async () => {
  const { readFile } = await import("node:fs/promises");
  const migration0061Sql = await readFile(
    new URL(
      "../migrations/0061_external_plan_sync_state_and_mapping_fields/migration.sql",
      import.meta.url,
    ),
    "utf8",
  );
  await withPglite(async (databaseUrl) => {
    await runCoreMigrations({ databaseUrl, dialect: "pglite" });
    await query(
      databaseUrl,
      `INSERT INTO t_user(id,name,email,email_verified,created_at,updated_at) VALUES
        ('u-sync','Sync','sync@example.test',true,now(),now());
      INSERT INTO t_external_provider_connection(id,user_id,provider,region,credential_ciphertext,status,metadata,created_at,updated_at) VALUES
        ('conn-sync','u-sync','intervals_icu','', 'enc', 'ACTIVE',
         '{"planSync":{"exportPlannedWorkouts":true},"planRolling":{"lastCompletedLocalDate":"2026-12-08"}}'::jsonb,
         now(), now());
      INSERT INTO t_plan_workout(id,created_at,updated_at,user_id,day_offset,session_index,scheduled_date,sport_type,text,status) VALUES
        ('w-sync-1',now(),now(),'u-sync',0,1,'2026-12-10'::date,'RUN','Easy run','PLANNED');
      INSERT INTO t_plan_workout_external_mapping(id,created_at,updated_at,user_id,provider,connection_id,plan_workout_id,external_event_id,metadata) VALUES
        ('map-1',now(),now(),'u-sync','intervals_icu','conn-sync','w-sync-1','ext-1','{"scheduledDate":"2026-12-10","scheduleId":"sched-1"}'::jsonb),
        ('map-2',now(),now(),'u-sync','intervals_icu','conn-sync',NULL,'ext-2','{"scheduledDate":"2026-12-11","scheduleId":"sched-2"}'::jsonb);`,
    );

    // Re-running 0061 SQL twice must succeed idempotently and backfill scheduled_date, external_schedule_id, and sync state.
    await query(databaseUrl, migration0061Sql);
    await query(databaseUrl, migration0061Sql);

    const mappings = await query(
      databaseUrl,
      `SELECT id, scheduled_date::text AS scheduled_date, external_schedule_id
       FROM t_plan_workout_external_mapping
       ORDER BY id`,
    );
    assert.deepEqual(mappings.rows, [
      { id: "map-1", scheduled_date: "2026-12-10", external_schedule_id: "sched-1" },
      { id: "map-2", scheduled_date: "2026-12-11", external_schedule_id: "sched-2" },
    ]);

    const syncState = await query(
      databaseUrl,
      `SELECT connection_id, last_daily_synced_local_date FROM t_external_plan_sync_state WHERE connection_id = 'conn-sync'`,
    );
    assert.deepEqual(syncState.rows, [
      { connection_id: "conn-sync", last_daily_synced_local_date: "2026-12-08" },
    ]);

    const states = await query(
      databaseUrl,
      'SELECT unnest(enum_range(NULL::"enum_plan_workout_external_sync_state"))::text AS state',
    );
    assert.ok(states.rows.some((r) => r.state === "SKIPPED_UNSUPPORTED"));

    // Lease pair CHECK constraint rejects half-set lease_token without lease_expires_at.
    await assert.rejects(
      query(
        databaseUrl,
        `UPDATE t_external_plan_sync_state SET lease_token = 'tok-only', lease_expires_at = NULL WHERE connection_id = 'conn-sync'`,
      ),
      /chk_external_plan_sync_state_lease_pair/,
    );
  });
});
