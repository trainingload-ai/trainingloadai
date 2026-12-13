import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const root = new URL('../migrations/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('manifest.json', root), 'utf8'));

async function runMigrationsUpTo(db, stopAtId) {
  for (const entry of manifest.migrations) {
    if (entry.id === stopAtId) break;
    if (entry.id === '0007_single_owner') continue;
    await db.exec(await readFile(new URL(entry.file, root), 'utf8'));
  }
}

async function runMigrationsFrom(db, startAtId) {
  let started = false;
  for (const entry of manifest.migrations) {
    if (entry.id === startAtId) started = true;
    if (!started) continue;
    if (entry.id === '0007_single_owner') continue;
    await db.exec(await readFile(new URL(entry.file, root), 'utf8'));
  }
}

test('0055_single_primary_plan consolidates multi-plan legacy users without dropping workouts, links, steps, coach context, or external mappings', async () => {
  const db = new PGlite();
  try {
    await runMigrationsUpTo(db, '0055_single_primary_plan');

    // Seed users, activities, external connections
    await db.exec(`
      INSERT INTO "t_user"(id, name, email, email_verified, created_at, updated_at) VALUES
        ('u1', 'Multi Plan Athlete', 'u1@fixtures.invalid', true, now(), now()),
        ('u2', 'Paused Plan Athlete', 'u2@fixtures.invalid', true, now(), now()),
        ('u3', 'Orphan Only Athlete', 'u3@fixtures.invalid', true, now(), now());

      INSERT INTO "t_activity"(id, user_id, hash_id, activity_name, start_time, sport_type, timer_time, elapsed_time, created_at, updated_at) VALUES
        (101, 'u1', 'act-hash-101', 'Done Active Run', '2026-12-06T08:00:00Z', 'RUN', 3600, 3600, now(), now()),
        (102, 'u1', 'act-hash-102', 'Done Old Run', '2026-11-01T08:00:00Z', 'RUN', 2400, 2400, now(), now()),
        (201, 'u2', 'act-hash-201', 'U2 Old Run', '2026-11-15T08:00:00Z', 'RUN', 1800, 1800, now(), now());

      INSERT INTO "t_external_provider_connection"(id, user_id, provider, credential_ciphertext, external_athlete_id, updated_at) VALUES
        ('conn-u1-icu', 'u1', 'intervals_icu', 'cipher', 'ath-u1', now());

      -- u1: 1 ACTIVE + 1 COMPLETED + 1 DRAFT plan
      INSERT INTO "t_plan"(id, user_id, title, source_type, status, planning_mode, period_weeks, start_date, created_at, updated_at, activated_at) VALUES
        ('p_u1_active', 'u1', 'Primary Active', 'AI', 'ACTIVE', 'ROLLING', NULL, '2026-12-01', '2026-12-01T00:00:00Z', '2026-12-10T00:00:00Z', '2026-12-01T00:00:00Z'),
        ('p_u1_old', 'u1', 'Autumn Block', 'MANUAL', 'COMPLETED', 'FIXED', 8, '2026-11-01', '2026-11-01T00:00:00Z', '2026-11-30T00:00:00Z', '2026-11-01T00:00:00Z'),
        ('p_u1_draft', 'u1', 'Spring Draft', 'AI', 'DRAFT', 'FIXED', 4, '2026-12-20', '2026-12-05T00:00:00Z', '2026-12-11T00:00:00Z', NULL);

      -- u2: no ACTIVE plan -> PAUSED should win over COMPLETED and adopt COMPLETED's coach context
      INSERT INTO "t_plan"(id, user_id, title, source_type, status, planning_mode, period_weeks, start_date, created_at, updated_at) VALUES
        ('p_u2_paused', 'u2', 'Paused Primary', 'AI', 'PAUSED', 'FIXED', 6, '2026-12-01', '2026-12-01T00:00:00Z', '2026-12-08T00:00:00Z'),
        ('p_u2_done', 'u2', 'Completed Plan', 'MANUAL', 'COMPLETED', 'FIXED', 4, '2026-11-10', '2026-11-10T00:00:00Z', '2026-11-30T00:00:00Z');

      -- Workouts across u1 plans including same-day slot collision on 2026-12-20
      INSERT INTO "t_plan_workout"(id, user_id, plan_id, day_offset, session_index, scheduled_date, sport_type, name, text, status, completed_at, created_at, updated_at) VALUES
        ('w_u1_done_active', 'u1', 'p_u1_active', 5, 1, '2026-12-06', 'RUN', 'Active Done', '10km easy', 'DONE', '2026-12-06T09:00:00Z', '2026-12-01T00:00:00Z', now()),
        ('w_u1_future_active', 'u1', 'p_u1_active', 19, 1, '2026-12-20', 'RUN', 'Active Threshold', '5x1km', 'PLANNED', NULL, '2026-12-01T00:00:00Z', now()),
        ('w_u1_done_old', 'u1', 'p_u1_old', 0, 1, '2026-11-01', 'RUN', 'Old Done', '8km easy', 'DONE', '2026-11-01T09:00:00Z', '2026-11-01T00:00:00Z', now()),
        ('w_u1_conflict_old', 'u1', 'p_u1_old', 49, 1, '2026-12-20', 'RUN', 'Old Same-Day', '6km recovery', 'PLANNED', NULL, '2026-11-02T00:00:00Z', now()),
        ('w_u1_draft_nodate', 'u1', 'p_u1_draft', 5, 1, NULL, 'RUN', 'Draft Future', '12km long', 'PLANNED', NULL, '2026-12-05T00:00:00Z', now()),
        -- u2 workouts
        ('w_u2_done_old', 'u2', 'p_u2_done', 5, 1, '2026-11-15', 'RUN', 'U2 Done', '5km', 'DONE', '2026-11-15T09:00:00Z', '2026-11-10T00:00:00Z', now()),
        -- u3 orphan workout (no plan yet)
        ('w_u3_orphan', 'u3', NULL, 0, 1, '2026-12-18', 'RUN', 'Orphan Run', '6km', 'PLANNED', NULL, '2026-12-10T00:00:00Z', now());

      -- Workout steps on both primary and merged workouts
      INSERT INTO "t_plan_workout_step"(id, workout_id, order_index, step_type, duration_type, duration_value, updated_at) VALUES
        ('step_active', 'w_u1_done_active', 0, 'WORK', 'TIME', 3600, now()),
        ('step_old', 'w_u1_done_old', 0, 'WORK', 'TIME', 2400, now());

      -- Activity links on both primary and merged workouts
      INSERT INTO "t_plan_workout_activity_link"(id, plan_id, plan_workout_id, activity_id, source, role) VALUES
        ('link_u1_active', 'p_u1_active', 'w_u1_done_active', 101, 'MANUAL', 'PRIMARY'),
        ('link_u1_old', 'p_u1_old', 'w_u1_done_old', 102, 'MANUAL', 'PRIMARY'),
        ('link_u2_old', 'p_u2_done', 'w_u2_done_old', 201, 'MANUAL', 'PRIMARY');

      -- External sync mappings on primary and merged workouts
      INSERT INTO "t_plan_workout_external_mapping"(
        id, user_id, connection_id, provider, plan_workout_id, external_event_id,
        external_athlete_id, sync_state, origin, metadata, created_at, updated_at
      ) VALUES
        ('map_u1_active', 'u1', 'conn-u1-icu', 'intervals_icu', 'w_u1_done_active', 'evt-1', 'ath-u1', 'SYNCED', 'LOCAL', '{"scheduledDate":"2026-12-06"}'::jsonb, now(), now()),
        ('map_u1_old_done', 'u1', 'conn-u1-icu', 'intervals_icu', 'w_u1_done_old', 'evt-2', 'ath-u1', 'SYNCED', 'LOCAL', '{"scheduledDate":"2026-11-01"}'::jsonb, now(), now()),
        ('map_u1_old_future', 'u1', 'conn-u1-icu', 'intervals_icu', 'w_u1_conflict_old', 'evt-3', 'ath-u1', 'SYNCED', 'LOCAL', '{"scheduledDate":"2026-12-20"}'::jsonb, now(), now());

      -- Coach context & summary: u1 on primary plan, u2 only on retired plan
      INSERT INTO "t_coach_context"(id, user_id, plan_id, created_at, updated_at) VALUES
        ('ctx_u1', 'u1', 'p_u1_active', now(), now()),
        ('ctx_u2_old', 'u2', 'p_u2_done', now(), now());
      INSERT INTO "t_coach_summary"(id, context_id, user_id, plan_id, markdown, updated_at) VALUES
        ('sum_u1', 'ctx_u1', 'u1', 'p_u1_active', 'U1 summary', now()),
        ('sum_u2_old', 'ctx_u2_old', 'u2', 'p_u2_done', 'U2 summary', now());

      -- Calendar drafts: u1 has current=true on BOTH active and old plan (must not violate unique)
      INSERT INTO "t_plan_calendar_draft"(id, user_id, plan_id, current, data, created_at, updated_at) VALUES
        ('draft_u1_active', 'u1', 'p_u1_active', true, '{"status":"EDITING"}'::jsonb, '2026-12-09T00:00:00Z', '2026-12-10T00:00:00Z'),
        ('draft_u1_old', 'u1', 'p_u1_old', true, '{"status":"EDITING"}'::jsonb, '2026-11-20T00:00:00Z', '2026-11-25T00:00:00Z');

      -- Template preview pointing to retired plan
      INSERT INTO "t_plan_template_preview"(id, user_id, token_hash, template_key, template_version, template_content_hash, variant_id, locale, normalized_input, payload, created_plan_id, expires_at, updated_at) VALUES
        ('tpl_u1_old', 'u1', 'hash-1', '10k-finish', '1', 'content-hash-1', 'standard', 'en', '{}'::jsonb, '{}'::jsonb, 'p_u1_old', now() + interval '1 day', now());
    `);

    // Run 0055 through 0063
    await runMigrationsFrom(db, '0055_single_primary_plan');

    // 1. Exactly one ACTIVE ROLLING primary plan per user (u3 gets backfilled by 0060)
    const { rows: plans } = await db.query(
      'SELECT id, user_id, status, planning_mode, start_date::text AS start_date FROM "t_plan" ORDER BY user_id',
    );
    assert.equal(plans.length, 3);
    assert.equal(plans[0].user_id, 'u1');
    assert.equal(plans[0].id, 'p_u1_active');
    assert.equal(plans[0].status, 'ACTIVE');
    assert.equal(plans[0].planning_mode, 'ROLLING');
    assert.equal(plans[0].start_date, '2026-11-01');

    assert.equal(plans[1].user_id, 'u2');
    assert.equal(plans[1].id, 'p_u2_paused');
    assert.equal(plans[1].status, 'ACTIVE');
    assert.equal(plans[1].planning_mode, 'ROLLING');
    assert.equal(plans[1].start_date, '2026-11-15');

    assert.equal(plans[2].user_id, 'u3');
    assert.equal(plans[2].status, 'ACTIVE');

    // 2. All 5 u1 workouts preserved on p_u1_active with collision-free session_index and valid day_offset
    const { rows: u1Workouts } = await db.query(
      `SELECT id, plan_id, day_offset, session_index, scheduled_date::text AS scheduled_date, status
       FROM "t_plan_workout" WHERE user_id = 'u1' ORDER BY scheduled_date, session_index`,
    );
    assert.equal(u1Workouts.length, 5);
    assert.ok(u1Workouts.every((w) => w.plan_id === 'p_u1_active'));
    assert.ok(u1Workouts.every((w) => w.day_offset >= 0));
    const dec20 = u1Workouts.filter((w) => w.scheduled_date === '2026-12-20');
    assert.equal(dec20.length, 2);
    assert.deepEqual(
      dec20.map((w) => ({ id: w.id, session_index: w.session_index, day_offset: w.day_offset })),
      [
        { id: 'w_u1_future_active', session_index: 1, day_offset: 49 },
        { id: 'w_u1_conflict_old', session_index: 2, day_offset: 49 },
      ],
    );
    const draftWorkout = u1Workouts.find((w) => w.id === 'w_u1_draft_nodate');
    assert.equal(draftWorkout?.scheduled_date, '2026-12-25');
    assert.equal(draftWorkout?.day_offset, 54);

    // 3. Steps, activity links, and external sync mappings are 100% preserved with ZERO NULL plan_workout_id
    const { rows: steps } = await db.query('SELECT id FROM "t_plan_workout_step" ORDER BY id');
    assert.deepEqual(steps.map((s) => s.id), ['step_active', 'step_old']);

    const { rows: links } = await db.query(
      'SELECT id, plan_id, plan_workout_id, activity_id FROM "t_plan_workout_activity_link" ORDER BY id',
    );
    assert.deepEqual(links, [
      { id: 'link_u1_active', plan_id: 'p_u1_active', plan_workout_id: 'w_u1_done_active', activity_id: 101 },
      { id: 'link_u1_old', plan_id: 'p_u1_active', plan_workout_id: 'w_u1_done_old', activity_id: 102 },
      { id: 'link_u2_old', plan_id: 'p_u2_paused', plan_workout_id: 'w_u2_done_old', activity_id: 201 },
    ]);

    const { rows: mappings } = await db.query(
      'SELECT id, plan_workout_id, scheduled_date::text AS scheduled_date FROM "t_plan_workout_external_mapping" ORDER BY id',
    );
    assert.deepEqual(mappings, [
      { id: 'map_u1_active', plan_workout_id: 'w_u1_done_active', scheduled_date: '2026-12-06' },
      { id: 'map_u1_old_done', plan_workout_id: 'w_u1_done_old', scheduled_date: '2026-11-01' },
      { id: 'map_u1_old_future', plan_workout_id: 'w_u1_conflict_old', scheduled_date: '2026-12-20' },
    ]);

    // 4. Coach context, summary, calendar drafts, and template previews survived
    const { rows: contexts } = await db.query(
      'SELECT id, user_id, plan_id FROM "t_coach_context" ORDER BY user_id',
    );
    assert.deepEqual(contexts, [
      { id: 'ctx_u1', user_id: 'u1', plan_id: 'p_u1_active' },
      { id: 'ctx_u2_old', user_id: 'u2', plan_id: 'p_u2_paused' },
    ]);
    const { rows: summaries } = await db.query(
      'SELECT id, plan_id FROM "t_coach_summary" ORDER BY id',
    );
    assert.deepEqual(summaries, [
      { id: 'sum_u1', plan_id: 'p_u1_active' },
      { id: 'sum_u2_old', plan_id: 'p_u2_paused' },
    ]);
    const { rows: drafts } = await db.query(
      'SELECT id, plan_id, current FROM "t_plan_calendar_draft" ORDER BY id',
    );
    assert.deepEqual(drafts, [
      { id: 'draft_u1_active', plan_id: 'p_u1_active', current: true },
      { id: 'draft_u1_old', plan_id: 'p_u1_active', current: null },
    ]);
    const { rows: previews } = await db.query(
      'SELECT id, created_plan_id FROM "t_plan_template_preview" ORDER BY id',
    );
    assert.deepEqual(previews, [{ id: 'tpl_u1_old', created_plan_id: 'p_u1_active' }]);

    // 5. Idempotency: re-running 0055 SQL on already-migrated DB succeeds and changes nothing
    const sql0055 = await readFile(new URL('0055_single_primary_plan/migration.sql', root), 'utf8');
    await db.exec(sql0055);
    const { rows: plansAfterRerun } = await db.query(
      'SELECT id, user_id, status FROM "t_plan" ORDER BY user_id',
    );
    assert.equal(plansAfterRerun.length, 3);
    const { rows: workoutsAfterRerun } = await db.query(
      'SELECT COUNT(*)::int AS count FROM "t_plan_workout"',
    );
    assert.equal(workoutsAfterRerun[0].count, 7);
  } finally {
    await db.close();
  }
});

test('0055_single_primary_plan succeeds cleanly on an empty fresh-install database', async () => {
  const db = new PGlite();
  try {
    await runMigrationsUpTo(db, '0055_single_primary_plan');
    await runMigrationsFrom(db, '0055_single_primary_plan');
    const { rows } = await db.query('SELECT COUNT(*)::int AS count FROM "t_plan"');
    assert.equal(rows[0].count, 0);
  } finally {
    await db.close();
  }
});
