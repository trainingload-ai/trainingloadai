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

/**
 * Mirrors PlanExternalSyncService.findExportWindowWorkouts() SQL predicate:
 * scheduled_date IN [start, end], status = 'PLANNED', no active activity link,
 * and attached to an ACTIVE plan (or orphan plan_id IS NULL).
 */
async function queryExportWindowWorkouts(db, userId, startYmd, endYmd) {
  const { rows } = await db.query(
    `
      SELECT w."id", w."plan_id", w."scheduled_date"::text AS scheduled_date, w."status"
      FROM "t_plan_workout" w
      LEFT JOIN "t_plan" p ON p."id" = w."plan_id"
      WHERE w."user_id" = $1
        AND w."scheduled_date" >= $2::date
        AND w."scheduled_date" <= $3::date
        AND w."status" = 'PLANNED'::"enum_plan_workout_status"
        AND NOT EXISTS (
          SELECT 1
          FROM "t_plan_workout_activity_link" l
          WHERE l."plan_workout_id" = w."id"
            AND l."unlinked_at" IS NULL
        )
        AND (
          w."plan_id" IS NULL
          OR p."status" = 'ACTIVE'::"enum_plan_status"
        )
      ORDER BY w."scheduled_date" ASC, w."session_index" ASC, w."id" ASC
    `,
    [userId, startYmd, endYmd],
  );
  return rows;
}

test('0055_single_primary_plan R1: single never-activated DRAFT and single CANCELLED plans never backfill CURRENT_DATE or export unconfirmed workouts', async () => {
  const db = new PGlite();
  try {
    await runMigrationsUpTo(db, '0055_single_primary_plan');

    await db.exec(`
      INSERT INTO "t_user"(id, name, email, email_verified, created_at, updated_at) VALUES
        ('u_draft_only', 'Draft Only', 'draft@fixtures.invalid', true, now(), now()),
        ('u_draft_dated', 'Draft With Tentative Dates', 'draft-dated@fixtures.invalid', true, now(), now()),
        ('u_cancelled_only', 'Cancelled Only', 'cancelled@fixtures.invalid', true, now(), now()),
        ('u_active_only', 'Single Active', 'active@fixtures.invalid', true, now(), now());

      INSERT INTO "t_activity"(id, user_id, hash_id, activity_name, start_time, sport_type, timer_time, elapsed_time, created_at, updated_at) VALUES
        (301, 'u_cancelled_only', 'act-can-301', 'Cancelled Done Run', '2026-11-10T08:00:00Z', 'RUN', 2400, 2400, now(), now()),
        (401, 'u_active_only', 'act-act-401', 'Active Done Run', '2026-12-06T08:00:00Z', 'RUN', 3600, 3600, now(), now());

      INSERT INTO "t_external_provider_connection"(id, user_id, provider, credential_ciphertext, external_athlete_id, updated_at) VALUES
        ('conn-act', 'u_active_only', 'intervals_icu', 'cipher', 'ath-act', now());

      INSERT INTO "t_plan"(id, user_id, title, source_type, status, planning_mode, period_weeks, start_date, created_at, updated_at, activated_at, cancelled_at) VALUES
        ('p_draft_only', 'u_draft_only', 'Unstarted Draft', 'AI', 'DRAFT', 'FIXED', 4, NULL, '2026-12-01T00:00:00Z', '2026-12-10T00:00:00Z', NULL, NULL),
        ('p_draft_dated', 'u_draft_dated', 'Dated Draft', 'AI', 'DRAFT', 'FIXED', 4, (CURRENT_DATE + 1), '2026-12-01T00:00:00Z', '2026-12-10T00:00:00Z', NULL, NULL),
        ('p_cancelled_only', 'u_cancelled_only', 'Cancelled Plan', 'MANUAL', 'CANCELLED', 'FIXED', 8, '2026-11-01', '2026-11-01T00:00:00Z', '2026-12-01T00:00:00Z', '2026-11-01T00:00:00Z', '2026-12-01T00:00:00Z'),
        ('p_active_only', 'u_active_only', 'Active Plan', 'AI', 'ACTIVE', 'ROLLING', NULL, '2026-12-01', '2026-12-01T00:00:00Z', '2026-12-10T00:00:00Z', '2026-12-01T00:00:00Z', NULL);

      INSERT INTO "t_plan_workout"(id, user_id, plan_id, day_offset, session_index, scheduled_date, sport_type, name, text, status, completed_at, created_at, updated_at) VALUES
        -- Never-activated DRAFT with NULL start_date and NULL scheduled_date
        ('w_draft_0', 'u_draft_only', 'p_draft_only', 0, 1, NULL, 'RUN', 'Draft Day 1', '6km easy', 'PLANNED', NULL, now(), now()),
        ('w_draft_2', 'u_draft_only', 'p_draft_only', 2, 1, NULL, 'RUN', 'Draft Day 3', '8km tempo', 'PLANNED', NULL, now(), now()),
        -- Never-activated DRAFT with tentative future scheduled_date
        ('w_draft_dated_1', 'u_draft_dated', 'p_draft_dated', 0, 1, (CURRENT_DATE + 1), 'RUN', 'Tentative Draft', '10km easy', 'PLANNED', NULL, now(), now()),
        -- CANCELLED plan with 1 past DONE + linked workout and 1 unconfirmed future PLANNED workout
        ('w_can_done', 'u_cancelled_only', 'p_cancelled_only', 9, 1, '2026-11-10', 'RUN', 'Done Before Cancel', '8km easy', 'DONE', '2026-11-10T09:00:00Z', now(), now()),
        ('w_can_future', 'u_cancelled_only', 'p_cancelled_only', 45, 1, (CURRENT_DATE + 2), 'RUN', 'Cancelled Future', '12km tempo', 'PLANNED', NULL, now(), now()),
        -- Single ACTIVE plan with DONE + future PLANNED workouts
        ('w_act_done', 'u_active_only', 'p_active_only', 5, 1, '2026-12-06', 'RUN', 'Active Done', '10km easy', 'DONE', '2026-12-06T09:00:00Z', now(), now()),
        ('w_act_future', 'u_active_only', 'p_active_only', 15, 1, (CURRENT_DATE + 2), 'RUN', 'Active Future', '5x1km', 'PLANNED', NULL, now(), now());

      INSERT INTO "t_plan_workout_step"(id, workout_id, order_index, step_type, duration_type, duration_value, updated_at) VALUES
        ('step_act_future', 'w_act_future', 0, 'WORK', 'TIME', 1800, now());

      INSERT INTO "t_plan_workout_activity_link"(id, plan_id, plan_workout_id, activity_id, source, role) VALUES
        ('link_can_done', 'p_cancelled_only', 'w_can_done', 301, 'MANUAL', 'PRIMARY'),
        ('link_act_done', 'p_active_only', 'w_act_done', 401, 'MANUAL', 'PRIMARY');

      INSERT INTO "t_plan_workout_external_mapping"(
        id, user_id, connection_id, provider, plan_workout_id, external_event_id,
        external_athlete_id, sync_state, origin, metadata, created_at, updated_at
      ) VALUES
        ('map_act_done', 'u_active_only', 'conn-act', 'intervals_icu', 'w_act_done', 'evt-act-1', 'ath-act', 'SYNCED', 'LOCAL', '{"scheduledDate":"2026-12-06"}'::jsonb, now(), now());

      INSERT INTO "t_coach_context"(id, user_id, plan_id, created_at, updated_at) VALUES
        ('ctx_act', 'u_active_only', 'p_active_only', now(), now());
      INSERT INTO "t_plan_calendar_draft"(id, user_id, plan_id, current, data, created_at, updated_at) VALUES
        ('cdraft_act', 'u_active_only', 'p_active_only', true, '{"status":"EDITING"}'::jsonb, now(), now());
    `);

    // Run 0055 through latest (0063)
    await runMigrationsFrom(db, '0055_single_primary_plan');

    // Compute export window [CURRENT_DATE - 1, CURRENT_DATE + 14]
    const { rows: [win] } = await db.query(
      `SELECT (CURRENT_DATE - 1)::text AS start_ymd, (CURRENT_DATE + 14)::text AS end_ymd`,
    );

    // 1) Single never-activated DRAFT plan: stays DRAFT, start_date NULL, activated_at NULL,
    //    workouts preserved with scheduled_date IS NULL, 0 exportable workouts.
    const { rows: [draftPlan] } = await db.query(
      `SELECT id, status, start_date::text AS start_date, activated_at FROM "t_plan" WHERE user_id = 'u_draft_only'`,
    );
    assert.equal(draftPlan.id, 'p_draft_only');
    assert.equal(draftPlan.status, 'DRAFT');
    assert.equal(draftPlan.start_date, null);
    assert.equal(draftPlan.activated_at, null);

    const { rows: draftWorkouts } = await db.query(
      `SELECT id, plan_id, scheduled_date::text AS scheduled_date, status FROM "t_plan_workout" WHERE user_id = 'u_draft_only' ORDER BY id`,
    );
    assert.deepEqual(draftWorkouts, [
      { id: 'w_draft_0', plan_id: 'p_draft_only', scheduled_date: null, status: 'PLANNED' },
      { id: 'w_draft_2', plan_id: 'p_draft_only', scheduled_date: null, status: 'PLANNED' },
    ]);
    assert.equal((await queryExportWindowWorkouts(db, 'u_draft_only', win.start_ymd, win.end_ymd)).length, 0);

    // Even if ensurePrimaryPlanRow later activates the container, unconfirmed draft rows stay unscheduled (0 exported)
    await db.query(`UPDATE "t_plan" SET "status" = 'ACTIVE'::"enum_plan_status", "start_date" = CURRENT_DATE WHERE "id" = 'p_draft_only'`);
    assert.equal((await queryExportWindowWorkouts(db, 'u_draft_only', win.start_ymd, win.end_ymd)).length, 0);

    // 2) Tentative dated DRAFT plan: stays DRAFT, workout record preserved with scheduled_date cleared, 0 exported.
    const { rows: [datedDraftPlan] } = await db.query(
      `SELECT id, status, activated_at FROM "t_plan" WHERE user_id = 'u_draft_dated'`,
    );
    assert.equal(datedDraftPlan.status, 'DRAFT');
    assert.equal(datedDraftPlan.activated_at, null);
    const { rows: [datedDraftWorkout] } = await db.query(
      `SELECT id, scheduled_date::text AS scheduled_date, status FROM "t_plan_workout" WHERE id = 'w_draft_dated_1'`,
    );
    assert.equal(datedDraftWorkout.scheduled_date, null);
    assert.equal(datedDraftWorkout.status, 'PLANNED');
    assert.equal((await queryExportWindowWorkouts(db, 'u_draft_dated', win.start_ymd, win.end_ymd)).length, 0);

    // 3) Single CANCELLED plan: stays CANCELLED, DONE workout + activity link preserved,
    //    future unconfirmed PLANNED workout preserved with scheduled_date NULL, 0 exported.
    const { rows: [canPlan] } = await db.query(
      `SELECT id, status, cancelled_at FROM "t_plan" WHERE user_id = 'u_cancelled_only'`,
    );
    assert.equal(canPlan.status, 'CANCELLED');
    assert.ok(canPlan.cancelled_at !== null);
    const { rows: canWorkouts } = await db.query(
      `SELECT id, scheduled_date::text AS scheduled_date, status FROM "t_plan_workout" WHERE user_id = 'u_cancelled_only' ORDER BY id`,
    );
    assert.deepEqual(canWorkouts, [
      { id: 'w_can_done', scheduled_date: '2026-11-10', status: 'DONE' },
      { id: 'w_can_future', scheduled_date: null, status: 'PLANNED' },
    ]);
    const { rows: canLinks } = await db.query(
      `SELECT id, plan_id, plan_workout_id, activity_id FROM "t_plan_workout_activity_link" WHERE id = 'link_can_done'`,
    );
    assert.equal(canLinks.length, 1);
    assert.equal((await queryExportWindowWorkouts(db, 'u_cancelled_only', win.start_ymd, win.end_ymd)).length, 0);

    // 4) Single ACTIVE plan: 100% preserved including future exportable workout, step, link, mapping, context, draft.
    const { rows: [actPlan] } = await db.query(
      `SELECT id, status, planning_mode, start_date::text AS start_date FROM "t_plan" WHERE user_id = 'u_active_only'`,
    );
    assert.deepEqual(actPlan, {
      id: 'p_active_only',
      status: 'ACTIVE',
      planning_mode: 'ROLLING',
      start_date: '2026-12-01',
    });
    const activeExports = await queryExportWindowWorkouts(db, 'u_active_only', win.start_ymd, win.end_ymd);
    assert.deepEqual(activeExports.map((r) => r.id), ['w_act_future']);
    const { rows: actSteps } = await db.query(`SELECT id FROM "t_plan_workout_step" WHERE id = 'step_act_future'`);
    assert.equal(actSteps.length, 1);
    const { rows: actMaps } = await db.query(`SELECT id, plan_workout_id FROM "t_plan_workout_external_mapping" WHERE id = 'map_act_done'`);
    assert.deepEqual(actMaps, [{ id: 'map_act_done', plan_workout_id: 'w_act_done' }]);
    const { rows: actCtx } = await db.query(`SELECT id, plan_id FROM "t_coach_context" WHERE id = 'ctx_act'`);
    assert.deepEqual(actCtx, [{ id: 'ctx_act', plan_id: 'p_active_only' }]);
    const { rows: actDraft } = await db.query(`SELECT id, plan_id, current FROM "t_plan_calendar_draft" WHERE id = 'cdraft_act'`);
    assert.deepEqual(actDraft, [{ id: 'cdraft_act', plan_id: 'p_active_only', current: true }]);
  } finally {
    await db.close();
  }
});

test('0055_single_primary_plan R1 + R2: mixed ACTIVE+DRAFT+CANCELLED+COMPLETED plans and multi-CoachContext consolidation lose zero records and supersede secondary pending decisions', async () => {
  const db = new PGlite();
  try {
    await runMigrationsUpTo(db, '0055_single_primary_plan');

    await db.exec(`
      INSERT INTO "t_user"(id, name, email, email_verified, created_at, updated_at) VALUES
        ('u1', 'Mixed Four-Plan Athlete', 'u1@fixtures.invalid', true, now(), now()),
        ('u2', 'Paused + Two Secondary Contexts', 'u2@fixtures.invalid', true, now(), now()),
        ('u3', 'Orphan Only Athlete', 'u3@fixtures.invalid', true, now(), now());

      INSERT INTO "t_activity"(id, user_id, hash_id, activity_name, start_time, sport_type, timer_time, elapsed_time, created_at, updated_at) VALUES
        (101, 'u1', 'act-hash-101', 'Done Active Run', '2026-12-06T08:00:00Z', 'RUN', 3600, 3600, now(), now()),
        (102, 'u1', 'act-hash-102', 'Done Completed Run', '2026-11-01T08:00:00Z', 'RUN', 2400, 2400, now(), now()),
        (103, 'u1', 'act-hash-103', 'Done Cancelled Run', '2026-11-18T08:00:00Z', 'RUN', 2000, 2000, now(), now()),
        (201, 'u2', 'act-hash-201', 'U2 Old Run', '2026-11-15T08:00:00Z', 'RUN', 1800, 1800, now(), now());

      INSERT INTO "t_external_provider_connection"(id, user_id, provider, credential_ciphertext, external_athlete_id, updated_at) VALUES
        ('conn-u1-icu', 'u1', 'intervals_icu', 'cipher', 'ath-u1', now());

      -- u1: ACTIVE + COMPLETED + DRAFT + CANCELLED
      INSERT INTO "t_plan"(id, user_id, title, source_type, status, planning_mode, period_weeks, start_date, created_at, updated_at, activated_at, cancelled_at) VALUES
        ('p_u1_active', 'u1', 'Primary Active', 'AI', 'ACTIVE', 'ROLLING', NULL, '2026-12-01', '2026-12-01T00:00:00Z', '2026-12-10T00:00:00Z', '2026-12-01T00:00:00Z', NULL),
        ('p_u1_old', 'u1', 'Autumn Block', 'MANUAL', 'COMPLETED', 'FIXED', 8, '2026-11-01', '2026-11-01T00:00:00Z', '2026-11-30T00:00:00Z', '2026-11-01T00:00:00Z', NULL),
        ('p_u1_draft', 'u1', 'Spring Draft', 'AI', 'DRAFT', 'FIXED', 4, (CURRENT_DATE + 1), '2026-12-05T00:00:00Z', '2026-12-11T00:00:00Z', NULL, NULL),
        ('p_u1_cancelled', 'u1', 'Winter Cancelled', 'MANUAL', 'CANCELLED', 'FIXED', 6, '2026-11-15', '2026-11-15T00:00:00Z', '2026-12-02T00:00:00Z', '2026-11-15T00:00:00Z', '2026-12-02T00:00:00Z');

      -- u2: PAUSED primary (NO coach context) + COMPLETED + CANCELLED (BOTH have coach contexts & PROPOSED decisions)
      INSERT INTO "t_plan"(id, user_id, title, source_type, status, planning_mode, period_weeks, start_date, created_at, updated_at) VALUES
        ('p_u2_paused', 'u2', 'Paused Primary', 'AI', 'PAUSED', 'FIXED', 6, '2026-12-01', '2026-12-01T00:00:00Z', '2026-12-08T00:00:00Z'),
        ('p_u2_done', 'u2', 'Completed Plan', 'MANUAL', 'COMPLETED', 'FIXED', 4, '2026-11-10', '2026-11-10T00:00:00Z', '2026-11-30T00:00:00Z'),
        ('p_u2_cancelled', 'u2', 'Old Cancelled', 'MANUAL', 'CANCELLED', 'FIXED', 4, '2026-10-01', '2026-10-01T00:00:00Z', '2026-10-20T00:00:00Z');

      -- Workouts across u1 plans including same-day slot collision and draft/cancelled future unconfirmed items
      INSERT INTO "t_plan_workout"(id, user_id, plan_id, day_offset, session_index, scheduled_date, sport_type, name, text, status, completed_at, created_at, updated_at) VALUES
        ('w_u1_done_active', 'u1', 'p_u1_active', 5, 1, '2026-12-06', 'RUN', 'Active Done', '10km easy', 'DONE', '2026-12-06T09:00:00Z', '2026-12-01T00:00:00Z', now()),
        ('w_u1_future_active', 'u1', 'p_u1_active', 19, 1, (CURRENT_DATE + 3), 'RUN', 'Active Threshold', '5x1km', 'PLANNED', NULL, '2026-12-01T00:00:00Z', now()),
        ('w_u1_done_old', 'u1', 'p_u1_old', 0, 1, '2026-11-01', 'RUN', 'Old Done', '8km easy', 'DONE', '2026-11-01T09:00:00Z', '2026-11-01T00:00:00Z', now()),
        ('w_u1_conflict_old', 'u1', 'p_u1_old', 49, 1, (CURRENT_DATE + 3), 'RUN', 'Old Same-Day', '6km recovery', 'PLANNED', NULL, '2026-11-02T00:00:00Z', now()),
        ('w_u1_draft_nodate', 'u1', 'p_u1_draft', 5, 1, NULL, 'RUN', 'Draft Future NoDate', '12km long', 'PLANNED', NULL, '2026-12-05T00:00:00Z', now()),
        ('w_u1_draft_dated', 'u1', 'p_u1_draft', 1, 1, (CURRENT_DATE + 2), 'RUN', 'Draft Future Dated', '9km easy', 'PLANNED', NULL, '2026-12-05T00:00:00Z', now()),
        ('w_u1_can_done', 'u1', 'p_u1_cancelled', 3, 1, '2026-11-18', 'RUN', 'Cancelled Done', '7km easy', 'DONE', '2026-11-18T09:00:00Z', '2026-11-15T00:00:00Z', now()),
        ('w_u1_can_future', 'u1', 'p_u1_cancelled', 30, 1, (CURRENT_DATE + 4), 'RUN', 'Cancelled Unconfirmed', '14km progression', 'PLANNED', NULL, '2026-11-15T00:00:00Z', now()),
        -- u2 workouts
        ('w_u2_done_old', 'u2', 'p_u2_done', 5, 1, '2026-11-15', 'RUN', 'U2 Done', '5km', 'DONE', '2026-11-15T09:00:00Z', '2026-11-10T00:00:00Z', now()),
        -- u3 orphan workout (no plan yet, backfilled by 0060)
        ('w_u3_orphan', 'u3', NULL, 0, 1, '2026-12-18', 'RUN', 'Orphan Run', '6km', 'PLANNED', NULL, '2026-12-10T00:00:00Z', now());

      INSERT INTO "t_plan_workout_step"(id, workout_id, order_index, step_type, duration_type, duration_value, updated_at) VALUES
        ('step_active', 'w_u1_done_active', 0, 'WORK', 'TIME', 3600, now()),
        ('step_old', 'w_u1_done_old', 0, 'WORK', 'TIME', 2400, now());

      INSERT INTO "t_plan_workout_activity_link"(id, plan_id, plan_workout_id, activity_id, source, role) VALUES
        ('link_u1_active', 'p_u1_active', 'w_u1_done_active', 101, 'MANUAL', 'PRIMARY'),
        ('link_u1_old', 'p_u1_old', 'w_u1_done_old', 102, 'MANUAL', 'PRIMARY'),
        ('link_u1_can', 'p_u1_cancelled', 'w_u1_can_done', 103, 'MANUAL', 'PRIMARY'),
        ('link_u2_old', 'p_u2_done', 'w_u2_done_old', 201, 'MANUAL', 'PRIMARY');

      INSERT INTO "t_plan_workout_external_mapping"(
        id, user_id, connection_id, provider, plan_workout_id, external_event_id,
        external_athlete_id, sync_state, origin, metadata, created_at, updated_at
      ) VALUES
        ('map_u1_active', 'u1', 'conn-u1-icu', 'intervals_icu', 'w_u1_done_active', 'evt-1', 'ath-u1', 'SYNCED', 'LOCAL', '{"scheduledDate":"2026-12-06"}'::jsonb, now(), now()),
        ('map_u1_old_done', 'u1', 'conn-u1-icu', 'intervals_icu', 'w_u1_done_old', 'evt-2', 'ath-u1', 'SYNCED', 'LOCAL', '{"scheduledDate":"2026-11-01"}'::jsonb, now(), now()),
        ('map_u1_old_future', 'u1', 'conn-u1-icu', 'intervals_icu', 'w_u1_conflict_old', 'evt-3', 'ath-u1', 'SYNCED', 'LOCAL', '{"scheduledDate":"2026-12-20"}'::jsonb, now(), now());

      -- R2: THREE CoachContexts for u1 (primary + 2 secondary) and TWO secondary CoachContexts for u2
      INSERT INTO "t_coach_context"(id, user_id, plan_id, head_event_seq, created_at, updated_at) VALUES
        ('ctx_u1_primary', 'u1', 'p_u1_active', 2, '2026-12-01T00:00:00Z', '2026-12-10T00:00:00Z'),
        ('ctx_u1_old', 'u1', 'p_u1_old', 2, '2026-11-01T00:00:00Z', '2026-11-30T00:00:00Z'),
        ('ctx_u1_can', 'u1', 'p_u1_cancelled', 1, '2026-11-15T00:00:00Z', '2026-12-02T00:00:00Z'),
        ('ctx_u2_done', 'u2', 'p_u2_done', 1, '2026-11-10T00:00:00Z', '2026-11-30T00:00:00Z'),
        ('ctx_u2_can', 'u2', 'p_u2_cancelled', 1, '2026-10-01T00:00:00Z', '2026-10-20T00:00:00Z');

      -- Summaries on all 3 u1 contexts and both u2 secondary contexts
      INSERT INTO "t_coach_summary"(id, context_id, user_id, plan_id, adherence_score, markdown, created_at, updated_at) VALUES
        ('sum_u1_primary', 'ctx_u1_primary', 'u1', 'p_u1_active', 0.92, 'Primary summary', '2026-12-10T00:00:00Z', '2026-12-10T00:00:00Z'),
        ('sum_u1_old', 'ctx_u1_old', 'u1', 'p_u1_old', 0.88, 'Autumn summary', '2026-11-30T00:00:00Z', '2026-11-30T00:00:00Z'),
        ('sum_u1_can', 'ctx_u1_can', 'u1', 'p_u1_cancelled', 0.50, 'Winter cancelled summary', '2026-12-02T00:00:00Z', '2026-12-02T00:00:00Z'),
        ('sum_u2_done', 'ctx_u2_done', 'u2', 'p_u2_done', 0.95, 'U2 done summary', '2026-11-30T00:00:00Z', '2026-11-30T00:00:00Z'),
        ('sum_u2_can', 'ctx_u2_can', 'u2', 'p_u2_cancelled', 0.40, 'U2 cancelled summary', '2026-10-20T00:00:00Z', '2026-10-20T00:00:00Z');

      -- Threads on all contexts (overlapping MAIN kind!)
      INSERT INTO "t_coach_thread"(id, context_id, kind, status, head_msg_seq, created_at, updated_at) VALUES
        ('th_u1_primary', 'ctx_u1_primary', 'MAIN', 'OPEN', 2, '2026-12-01T00:00:00Z', '2026-12-10T00:00:00Z'),
        ('th_u1_old_main', 'ctx_u1_old', 'MAIN', 'OPEN', 2, '2026-11-01T00:00:00Z', '2026-11-30T00:00:00Z'),
        ('th_u1_old_sys', 'ctx_u1_old', 'SYSTEM', 'CLOSED', 1, '2026-11-05T00:00:00Z', '2026-11-20T00:00:00Z'),
        ('th_u1_can_main', 'ctx_u1_can', 'MAIN', 'OPEN', 2, '2026-11-15T00:00:00Z', '2026-12-02T00:00:00Z'),
        ('th_u2_done', 'ctx_u2_done', 'MAIN', 'OPEN', 1, '2026-11-10T00:00:00Z', '2026-11-30T00:00:00Z'),
        ('th_u2_can', 'ctx_u2_can', 'MAIN', 'OPEN', 1, '2026-10-01T00:00:00Z', '2026-10-20T00:00:00Z');

      -- Branches on all contexts
      INSERT INTO "t_coach_branch"(id, thread_id, context_id, status, base_event_seq, open_reason, head_msg_seq, created_at, updated_at) VALUES
        ('br_u1_primary', 'th_u1_primary', 'ctx_u1_primary', 'OPEN', 1, 'primary chat', 2, '2026-12-01T00:00:00Z', '2026-12-10T00:00:00Z'),
        ('br_u1_old', 'th_u1_old_main', 'ctx_u1_old', 'OPEN', 1, 'autumn adjustment', 2, '2026-11-01T00:00:00Z', '2026-11-30T00:00:00Z'),
        ('br_u1_can', 'th_u1_can_main', 'ctx_u1_can', 'APPLIED', 1, 'winter adaptation', 2, '2026-11-15T00:00:00Z', '2026-12-02T00:00:00Z'),
        ('br_u2_done', 'th_u2_done', 'ctx_u2_done', 'OPEN', 1, 'u2 done chat', 1, '2026-11-10T00:00:00Z', '2026-11-30T00:00:00Z'),
        ('br_u2_can', 'th_u2_can', 'ctx_u2_can', 'OPEN', 1, 'u2 can chat', 1, '2026-10-01T00:00:00Z', '2026-10-20T00:00:00Z');

      -- Branch messages (overlapping msg_seq per thread!)
      INSERT INTO "t_coach_branch_message"(id, thread_id, branch_id, msg_seq, role, content, created_at) VALUES
        ('msg_u1_p1', 'th_u1_primary', 'br_u1_primary', 1, 'user', '{"text":"Primary Q1"}'::jsonb, '2026-12-02T00:00:00Z'),
        ('msg_u1_p2', 'th_u1_primary', 'br_u1_primary', 2, 'assistant', '{"text":"Primary A1"}'::jsonb, '2026-12-02T00:01:00Z'),
        ('msg_u1_o1', 'th_u1_old_main', 'br_u1_old', 1, 'user', '{"text":"Autumn Q1"}'::jsonb, '2026-11-02T00:00:00Z'),
        ('msg_u1_o2', 'th_u1_old_main', 'br_u1_old', 2, 'assistant', '{"text":"Autumn A1"}'::jsonb, '2026-11-02T00:01:00Z'),
        ('msg_u1_os1', 'th_u1_old_sys', NULL, 1, 'system', '{"text":"Autumn sys"}'::jsonb, '2026-11-05T00:00:00Z'),
        ('msg_u1_c1', 'th_u1_can_main', 'br_u1_can', 1, 'user', '{"text":"Cancelled Q1"}'::jsonb, '2026-11-16T00:00:00Z'),
        ('msg_u1_c2', 'th_u1_can_main', 'br_u1_can', 2, 'assistant', '{"text":"Cancelled A1"}'::jsonb, '2026-11-16T00:01:00Z'),
        ('msg_u2_d1', 'th_u2_done', 'br_u2_done', 1, 'user', '{"text":"U2 done msg"}'::jsonb, '2026-11-11T00:00:00Z'),
        ('msg_u2_c1', 'th_u2_can', 'br_u2_can', 1, 'user', '{"text":"U2 can msg"}'::jsonb, '2026-10-02T00:00:00Z');

      -- Compaction on secondary branch
      INSERT INTO "t_coach_branch_compaction"(id, branch_id, from_seq, to_seq, summary_text, created_at) VALUES
        ('cmp_u1_old', 'br_u1_old', 1, 2, 'Autumn compacted summary', '2026-11-10T00:00:00Z');

      -- Decisions across primary & secondary contexts in all states
      INSERT INTO "t_coach_decision"(id, branch_id, context_id, state, risk_tier, decision_type, payload, base_event_seq, created_at) VALUES
        ('dec_u1_primary_proposed', 'br_u1_primary', 'ctx_u1_primary', 'PROPOSED', 'HIGH', 'PLAN_ADAPT', '{"kind":"primary"}'::jsonb, 1, '2026-12-09T00:00:00Z'),
        ('dec_u1_old_proposed', 'br_u1_old', 'ctx_u1_old', 'PROPOSED', 'HIGH', 'PLAN_ADAPT', '{"kind":"old_pending"}'::jsonb, 1, '2026-11-25T00:00:00Z'),
        ('dec_u1_old_applied', 'br_u1_old', 'ctx_u1_old', 'APPLIED', 'LOW', 'PLAN_SHIFT', '{"kind":"old_applied"}'::jsonb, 2, '2026-11-20T00:00:00Z'),
        ('dec_u1_can_draft', 'br_u1_can', 'ctx_u1_can', 'DRAFT', 'HIGH', 'PLAN_ADAPT', '{"kind":"can_draft"}'::jsonb, 1, '2026-11-28T00:00:00Z'),
        ('dec_u1_can_approved', 'br_u1_can', 'ctx_u1_can', 'APPROVED', 'HIGH', 'PLAN_ADAPT', '{"kind":"can_approved"}'::jsonb, 1, '2026-11-29T00:00:00Z'),
        ('dec_u1_can_rejected', 'br_u1_can', 'ctx_u1_can', 'REJECTED', 'LOW', 'PLAN_SHIFT', '{"kind":"can_rejected"}'::jsonb, 1, '2026-11-19T00:00:00Z'),
        ('dec_u2_done_proposed', 'br_u2_done', 'ctx_u2_done', 'PROPOSED', 'HIGH', 'PLAN_ADAPT', '{"kind":"u2_adopted_pending"}'::jsonb, 1, '2026-11-25T00:00:00Z'),
        ('dec_u2_can_proposed', 'br_u2_can', 'ctx_u2_can', 'PROPOSED', 'HIGH', 'PLAN_ADAPT', '{"kind":"u2_merged_pending"}'::jsonb, 1, '2026-10-15T00:00:00Z');

      INSERT INTO "t_coach_decision_option"(id, decision_id, option_key, title, is_selected, created_at) VALUES
        ('opt_u1_old_1', 'dec_u1_old_proposed', 'opt_a', 'Keep volume', true, '2026-11-25T00:00:00Z'),
        ('opt_u1_can_1', 'dec_u1_can_approved', 'opt_b', 'Cut intensity', true, '2026-11-29T00:00:00Z');

      INSERT INTO "t_coach_apply_attempt"(id, decision_id, attempt_no, base_event_seq, head_event_seq, result, created_at) VALUES
        ('att_u1_old_1', 'dec_u1_old_applied', 1, 2, 2, 'APPLIED', '2026-11-20T00:01:00Z');

      INSERT INTO "t_coach_commit"(id, context_id, decision_id, event_from_seq, event_to_seq, commit_message, created_at) VALUES
        ('com_u1_primary', 'ctx_u1_primary', NULL, 1, 2, 'Primary commit', '2026-12-06T00:00:00Z'),
        ('com_u1_old', 'ctx_u1_old', 'dec_u1_old_applied', 1, 2, 'Autumn commit', '2026-11-20T00:01:00Z'),
        ('com_u1_can', 'ctx_u1_can', NULL, 1, 1, 'Cancelled commit', '2026-11-18T00:01:00Z');

      -- Events with overlapping seq = 1, 2 across contexts
      INSERT INTO "t_coach_event"(id, context_id, seq, type, occurred_at, payload, decision_id, branch_id, commit_id, created_at) VALUES
        ('ev_u1_p1', 'ctx_u1_primary', 1, 'WORKOUT_COMPLETED', '2026-12-06T09:00:00Z', '{"from":"primary1"}'::jsonb, NULL, 'br_u1_primary', 'com_u1_primary', '2026-12-06T09:00:00Z'),
        ('ev_u1_p2', 'ctx_u1_primary', 2, 'ADAPTATION_APPLIED', '2026-12-08T09:00:00Z', '{"from":"primary2"}'::jsonb, NULL, 'br_u1_primary', 'com_u1_primary', '2026-12-08T09:00:00Z'),
        ('ev_u1_o1', 'ctx_u1_old', 1, 'WORKOUT_COMPLETED', '2026-11-01T09:00:00Z', '{"from":"old1"}'::jsonb, NULL, 'br_u1_old', 'com_u1_old', '2026-11-01T09:00:00Z'),
        ('ev_u1_o2', 'ctx_u1_old', 2, 'ADAPTATION_APPLIED', '2026-11-20T09:00:00Z', '{"from":"old2"}'::jsonb, 'dec_u1_old_applied', 'br_u1_old', 'com_u1_old', '2026-11-20T09:00:00Z'),
        ('ev_u1_c1', 'ctx_u1_can', 1, 'WORKOUT_COMPLETED', '2026-11-18T09:00:00Z', '{"from":"can1"}'::jsonb, NULL, 'br_u1_can', 'com_u1_can', '2026-11-18T09:00:00Z'),
        ('ev_u2_d1', 'ctx_u2_done', 1, 'WORKOUT_COMPLETED', '2026-11-15T09:00:00Z', '{"from":"u2d1"}'::jsonb, NULL, 'br_u2_done', NULL, '2026-11-15T09:00:00Z'),
        ('ev_u2_c1', 'ctx_u2_can', 1, 'WORKOUT_COMPLETED', '2026-10-05T09:00:00Z', '{"from":"u2c1"}'::jsonb, NULL, 'br_u2_can', NULL, '2026-10-05T09:00:00Z');

      -- Assessment + case referencing secondary context
      INSERT INTO "t_athlete_state_assessment"(
        id, user_id, as_of, timezone, state, confidence, decision_readiness,
        evidence_hash, policy_version, prompt_version, evidence_snapshot,
        dimensions, hypotheses, evidence_requests, safety_flags, limitations, expires_at
      ) VALUES (
        'asm-old', 'u1', '2026-11-20T00:00:00Z', 'UTC', 'STABLE', 0.9, 'SUFFICIENT',
        'evh-old', 'v1', 'v1', '{}'::jsonb,
        '{}'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '2026-12-20T00:00:00Z'
      );

      INSERT INTO "t_coach_assessment_case"(
        id, user_id, trigger_type, as_of, timezone, evidence_hash, dedupe_key, assessment_id,
        context_id, branch_id, decision_id, status, expires_at, created_at, updated_at
      ) VALUES
        (
          'case_u1_old', 'u1', 'POST_ACTIVITY', '2026-11-20T00:00:00Z', 'UTC', 'evh-old', 'dedupe-old', 'asm-old',
          'ctx_u1_old', 'br_u1_old', 'dec_u1_old_applied', 'RESOLVED', '2026-12-20T00:00:00Z', '2026-11-20T00:00:00Z', '2026-11-20T00:00:00Z'
        );

      -- Cycle review jobs on multiple contexts (exists at 0055, dropped by 0060)
      INSERT INTO "t_coach_cycle_review_job"(context_id, available_at) VALUES
        ('ctx_u1_primary', now()),
        ('ctx_u1_old', now()),
        ('ctx_u1_can', now());

      -- Calendar drafts: u1 has current=true on BOTH active and old plan
      INSERT INTO "t_plan_calendar_draft"(id, user_id, plan_id, current, data, created_at, updated_at) VALUES
        ('draft_u1_active', 'u1', 'p_u1_active', true, '{"status":"EDITING"}'::jsonb, '2026-12-09T00:00:00Z', '2026-12-10T00:00:00Z'),
        ('draft_u1_old', 'u1', 'p_u1_old', true, '{"status":"EDITING"}'::jsonb, '2026-11-20T00:00:00Z', '2026-11-25T00:00:00Z');

      -- Template preview pointing to retired plan
      INSERT INTO "t_plan_template_preview"(id, user_id, token_hash, template_key, template_version, template_content_hash, variant_id, locale, normalized_input, payload, created_plan_id, expires_at, updated_at) VALUES
        ('tpl_u1_old', 'u1', 'hash-1', '10k-finish', '1', 'content-hash-1', 'standard', 'en', '{}'::jsonb, '{}'::jsonb, 'p_u1_old', now() + interval '1 day', now());
    `);

    // Run 0055 through 0063
    await runMigrationsFrom(db, '0055_single_primary_plan');

    // 1. Exactly one surviving primary plan per user (u3 backfilled by 0060)
    const { rows: plans } = await db.query(
      'SELECT id, user_id, status, planning_mode, start_date::text AS start_date FROM "t_plan" ORDER BY user_id',
    );
    assert.equal(plans.length, 3);
    assert.deepEqual(plans[0], {
      id: 'p_u1_active',
      user_id: 'u1',
      status: 'ACTIVE',
      planning_mode: 'ROLLING',
      start_date: '2026-11-01',
    });
    assert.deepEqual(plans[1], {
      id: 'p_u2_paused',
      user_id: 'u2',
      status: 'ACTIVE',
      planning_mode: 'ROLLING',
      start_date: '2026-11-15',
    });
    assert.equal(plans[2].user_id, 'u3');
    assert.equal(plans[2].status, 'ACTIVE');

    // 2. R1 on mixed user: all 8 u1 workouts preserved on p_u1_active;
    //    DRAFT & CANCELLED unconfirmed workouts have scheduled_date = NULL and are NOT exported;
    //    DONE workouts (including CANCELLED DONE) and activity links are 100% preserved.
    const { rows: u1Workouts } = await db.query(
      `SELECT id, plan_id, day_offset, session_index, scheduled_date::text AS scheduled_date, status
       FROM "t_plan_workout" WHERE user_id = 'u1' ORDER BY id`,
    );
    assert.equal(u1Workouts.length, 8);
    assert.ok(u1Workouts.every((w) => w.plan_id === 'p_u1_active'));
    const byId = Object.fromEntries(u1Workouts.map((w) => [w.id, w]));
    assert.equal(byId.w_u1_draft_nodate.scheduled_date, null);
    assert.equal(byId.w_u1_draft_dated.scheduled_date, null);
    assert.equal(byId.w_u1_can_future.scheduled_date, null);
    assert.equal(byId.w_u1_can_done.scheduled_date, '2026-11-18');
    assert.equal(byId.w_u1_can_done.status, 'DONE');
    assert.equal(byId.w_u1_done_old.scheduled_date, '2026-11-01');
    assert.equal(byId.w_u1_future_active.session_index, 1);
    assert.equal(byId.w_u1_conflict_old.session_index, 2);
    assert.equal(byId.w_u1_future_active.day_offset, byId.w_u1_conflict_old.day_offset);

    const { rows: [win] } = await db.query(
      `SELECT (CURRENT_DATE - 1)::text AS start_ymd, (CURRENT_DATE + 14)::text AS end_ymd`,
    );
    const u1Exports = await queryExportWindowWorkouts(db, 'u1', win.start_ymd, win.end_ymd);
    assert.deepEqual(
      u1Exports.map((r) => r.id),
      ['w_u1_future_active', 'w_u1_conflict_old'],
    );
    assert.ok(!u1Exports.some((r) => ['w_u1_draft_nodate', 'w_u1_draft_dated', 'w_u1_can_future'].includes(r.id)));

    // 3. Steps, activity links (including cancelled plan's DONE link!), and external sync mappings preserved
    const { rows: steps } = await db.query('SELECT id FROM "t_plan_workout_step" ORDER BY id');
    assert.deepEqual(steps.map((s) => s.id), ['step_active', 'step_old']);

    const { rows: links } = await db.query(
      'SELECT id, plan_id, plan_workout_id, activity_id FROM "t_plan_workout_activity_link" ORDER BY id',
    );
    assert.deepEqual(links, [
      { id: 'link_u1_active', plan_id: 'p_u1_active', plan_workout_id: 'w_u1_done_active', activity_id: 101 },
      { id: 'link_u1_can', plan_id: 'p_u1_active', plan_workout_id: 'w_u1_can_done', activity_id: 103 },
      { id: 'link_u1_old', plan_id: 'p_u1_active', plan_workout_id: 'w_u1_done_old', activity_id: 102 },
      { id: 'link_u2_old', plan_id: 'p_u2_paused', plan_workout_id: 'w_u2_done_old', activity_id: 201 },
    ]);

    const { rows: mappings } = await db.query(
      'SELECT id, plan_workout_id FROM "t_plan_workout_external_mapping" ORDER BY id',
    );
    assert.deepEqual(mappings, [
      { id: 'map_u1_active', plan_workout_id: 'w_u1_done_active' },
      { id: 'map_u1_old_done', plan_workout_id: 'w_u1_done_old' },
      { id: 'map_u1_old_future', plan_workout_id: 'w_u1_conflict_old' },
    ]);

    // 4. R2: ZERO CoachContext child records lost for u1 (3 contexts -> 1) and u2 (2 contexts -> 1)
    const { rows: contexts } = await db.query(
      'SELECT id, user_id, plan_id, head_event_seq FROM "t_coach_context" ORDER BY user_id',
    );
    assert.deepEqual(contexts, [
      { id: 'ctx_u1_primary', user_id: 'u1', plan_id: 'p_u1_active', head_event_seq: 7 },
      { id: 'ctx_u2_done', user_id: 'u2', plan_id: 'p_u2_paused', head_event_seq: 3 },
    ]);

    // All 6 threads preserved; each context has exactly ONE MAIN thread
    const { rows: threads } = await db.query(
      'SELECT id, context_id, kind, status FROM "t_coach_thread" ORDER BY id',
    );
    assert.equal(threads.length, 6);
    assert.deepEqual(
      threads.filter((t) => t.kind === 'MAIN').map((t) => ({ id: t.id, context_id: t.context_id })),
      [
        { id: 'th_u1_primary', context_id: 'ctx_u1_primary' },
        { id: 'th_u2_done', context_id: 'ctx_u2_done' },
      ],
    );
    const thOldMain = threads.find((t) => t.id === 'th_u1_old_main');
    assert.equal(thOldMain?.context_id, 'ctx_u1_primary');
    assert.equal(thOldMain?.kind, 'SYSTEM');
    assert.equal(thOldMain?.status, 'CLOSED');

    // All 5 branches, 9 branch messages, and 1 compaction preserved
    const { rows: branches } = await db.query(
      'SELECT id, context_id, status, open_reason FROM "t_coach_branch" ORDER BY id',
    );
    assert.equal(branches.length, 5);
    assert.equal(branches.find((b) => b.id === 'br_u1_old')?.status, 'CLOSED');
    assert.match(branches.find((b) => b.id === 'br_u1_old')?.open_reason ?? '', /migrated_from_plan:p_u1_old/);
    assert.equal(branches.find((b) => b.id === 'br_u1_can')?.status, 'APPLIED');

    const { rows: messages } = await db.query(
      'SELECT id FROM "t_coach_branch_message" ORDER BY id',
    );
    assert.equal(messages.length, 9);

    const { rows: compactions } = await db.query(
      'SELECT id, branch_id FROM "t_coach_branch_compaction" ORDER BY id',
    );
    assert.deepEqual(compactions, [{ id: 'cmp_u1_old', branch_id: 'br_u1_old' }]);

    // All 8 decisions, 2 options, 1 apply attempt, 3 commits, 1 assessment case preserved
    const { rows: decisions } = await db.query(
      `SELECT id, context_id, state, payload->>'_migratedFromPlanId' AS from_plan, payload->>'_migratedPreviousState' AS prev_state
       FROM "t_coach_decision" ORDER BY id`,
    );
    assert.equal(decisions.length, 8);
    const decById = Object.fromEntries(decisions.map((d) => [d.id, d]));
    assert.equal(decById.dec_u1_primary_proposed.state, 'PROPOSED');
    assert.equal(decById.dec_u1_old_proposed.state, 'SUPERSEDED');
    assert.equal(decById.dec_u1_old_proposed.from_plan, 'p_u1_old');
    assert.equal(decById.dec_u1_old_proposed.prev_state, 'PROPOSED');
    assert.equal(decById.dec_u1_old_applied.state, 'APPLIED');
    assert.equal(decById.dec_u1_can_draft.state, 'SUPERSEDED');
    assert.equal(decById.dec_u1_can_approved.state, 'SUPERSEDED');
    assert.equal(decById.dec_u1_can_rejected.state, 'REJECTED');
    // Both u2 secondary contexts' PROPOSED decisions (adopted & merged) are safely SUPERSEDED
    assert.equal(decById.dec_u2_done_proposed.state, 'SUPERSEDED');
    assert.equal(decById.dec_u2_can_proposed.state, 'SUPERSEDED');

    const { rows: options } = await db.query('SELECT id FROM "t_coach_decision_option" ORDER BY id');
    assert.deepEqual(options.map((o) => o.id), ['opt_u1_can_1', 'opt_u1_old_1']);

    const { rows: attempts } = await db.query('SELECT id FROM "t_coach_apply_attempt" ORDER BY id');
    assert.deepEqual(attempts.map((a) => a.id), ['att_u1_old_1']);

    const { rows: commits } = await db.query(
      'SELECT id, context_id, event_from_seq, event_to_seq FROM "t_coach_commit" ORDER BY id',
    );
    assert.equal(commits.length, 3);
    assert.ok(commits.every((c) => c.context_id === 'ctx_u1_primary'));
    // Secondary commit event_from_seq / event_to_seq remapped to new non-overlapping seqs > 2
    assert.ok(commits.find((c) => c.id === 'com_u1_old').event_from_seq > 2);

    const { rows: cases } = await db.query(
      'SELECT id, context_id FROM "t_coach_assessment_case" ORDER BY id',
    );
    assert.deepEqual(cases, [{ id: 'case_u1_old', context_id: 'ctx_u1_primary' }]);

    // All 7 original events preserved + 3 archived summary events = 10 total events, unique seqs
    const { rows: u1Events } = await db.query(
      `SELECT id, seq, type, payload->>'_migratedFromPlanId' AS from_plan FROM "t_coach_event" WHERE context_id = 'ctx_u1_primary' ORDER BY seq`,
    );
    assert.equal(u1Events.length, 7);
    assert.deepEqual(u1Events.map((e) => e.seq), [1, 2, 3, 4, 5, 6, 7]);
    assert.equal(u1Events.filter((e) => e.type === 'CONTEXT_SUPERSEDED').length, 2);

    const { rows: u2Events } = await db.query(
      `SELECT id, seq, type FROM "t_coach_event" WHERE context_id = 'ctx_u2_done' ORDER BY seq`,
    );
    assert.equal(u2Events.length, 3);
    assert.deepEqual(u2Events.map((e) => e.seq), [1, 2, 3]);

    // Summaries consolidated with migrated markdown intact
    const { rows: summaries } = await db.query(
      'SELECT id, plan_id, markdown FROM "t_coach_summary" ORDER BY id',
    );
    assert.equal(summaries.length, 2);
    assert.equal(summaries[0].id, 'sum_u1_primary');
    assert.equal(summaries[0].plan_id, 'p_u1_active');
    assert.match(summaries[0].markdown, /Primary summary/);
    assert.match(summaries[0].markdown, /Autumn summary/);
    assert.match(summaries[0].markdown, /Winter cancelled summary/);
    assert.equal(summaries[1].id, 'sum_u2_done');
    assert.equal(summaries[1].plan_id, 'p_u2_paused');
    assert.match(summaries[1].markdown, /U2 done summary/);
    assert.match(summaries[1].markdown, /U2 cancelled summary/);

    // Calendar drafts & template previews preserved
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

    // 5. Strict idempotency: re-running 0055 SQL on already-migrated DB succeeds and mutates nothing
    const sql0055 = await readFile(new URL('0055_single_primary_plan/migration.sql', root), 'utf8');
    await db.exec(sql0055);
    const { rows: plansAfterRerun } = await db.query(
      'SELECT id, user_id, status FROM "t_plan" ORDER BY user_id',
    );
    assert.equal(plansAfterRerun.length, 3);
    const { rows: workoutsAfterRerun } = await db.query(
      'SELECT COUNT(*)::int AS count FROM "t_plan_workout"',
    );
    assert.equal(workoutsAfterRerun[0].count, 10);
    // Preserved unconfirmed draft/cancelled workouts MUST remain scheduled_date IS NULL after rerun!
    const { rows: nullAfterRerun } = await db.query(
      `SELECT id, scheduled_date FROM "t_plan_workout" WHERE id IN ('w_u1_draft_nodate', 'w_u1_draft_dated', 'w_u1_can_future') ORDER BY id`,
    );
    assert.ok(nullAfterRerun.every((r) => r.scheduled_date === null));
    const { rows: msgsAfterRerun } = await db.query('SELECT COUNT(*)::int AS count FROM "t_coach_branch_message"');
    assert.equal(msgsAfterRerun[0].count, 9);
  } finally {
    await db.close();
  }
});

test('0055_single_primary_plan R2 guard: aborts with RAISE EXCEPTION instead of cascade-deleting an unmigrated coach context', async () => {
  const db = new PGlite();
  try {
    await runMigrationsUpTo(db, '0055_single_primary_plan');

    // Seed an anomalous cross-user CoachContext attached to u1's non-primary plan so it
    // cannot be silently merged into u1's context; the pre-delete guard must abort.
    await db.exec(`
      INSERT INTO "t_user"(id, name, email, email_verified, created_at, updated_at) VALUES
        ('u1', 'Owner', 'u1@fixtures.invalid', true, now(), now()),
        ('u_other', 'Other', 'other@fixtures.invalid', true, now(), now());

      INSERT INTO "t_plan"(id, user_id, title, source_type, status, planning_mode, period_weeks, start_date, created_at, updated_at) VALUES
        ('p_primary', 'u1', 'Primary', 'AI', 'ACTIVE', 'ROLLING', NULL, '2026-12-01', now(), now()),
        ('p_secondary', 'u1', 'Secondary', 'MANUAL', 'COMPLETED', 'FIXED', 4, '2026-11-01', now(), now());

      INSERT INTO "t_coach_context"(id, user_id, plan_id, created_at, updated_at) VALUES
        ('ctx_primary', 'u1', 'p_primary', now(), now()),
        ('ctx_cross_user', 'u_other', 'p_secondary', now(), now());

      INSERT INTO "t_coach_thread"(id, context_id, kind, status, head_msg_seq, created_at, updated_at) VALUES
        ('th_cross', 'ctx_cross_user', 'MAIN', 'OPEN', 1, now(), now());
    `);

    const sql0055 = await readFile(new URL('0055_single_primary_plan/migration.sql', root), 'utf8');
    await assert.rejects(
      async () => {
        await db.exec('BEGIN;');
        try {
          await db.exec(sql0055);
          await db.exec('COMMIT;');
        } catch (err) {
          await db.exec('ROLLBACK;');
          throw err;
        }
      },
      /single_primary_plan migration aborted/,
    );

    // Verify rollback preserved both plans, both contexts, and the thread intact
    const { rows: plans } = await db.query('SELECT COUNT(*)::int AS count FROM "t_plan"');
    assert.equal(plans[0].count, 2);
    const { rows: threads } = await db.query('SELECT COUNT(*)::int AS count FROM "t_coach_thread"');
    assert.equal(threads[0].count, 1);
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
