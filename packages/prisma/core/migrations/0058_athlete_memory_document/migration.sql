CREATE TABLE "t_athlete_memory_document" (
  "user_id" TEXT NOT NULL PRIMARY KEY REFERENCES "t_user"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "markdown" TEXT NOT NULL,
  "timing" JSONB NOT NULL DEFAULT '[]',
  "provenance" JSONB NOT NULL DEFAULT '[]',
  "version" INTEGER NOT NULL DEFAULT 1,
  "user_edited_at" TIMESTAMPTZ(3),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL
);

-- Merge only current assertions. Duplicates are collapsed per athlete; resolved,
-- superseded, retracted, episodic and expired observations are discarded.
WITH eligible AS (
  SELECT f.*,
    lower(regexp_replace(btrim(f.claim), '\s+', ' ', 'g')) AS claim_key,
    COALESCE(f.valid_until,
      CASE f.decay_profile::text
        WHEN 'ACUTE_RECOVERY' THEN f.relevance_anchor_at + interval '72 hours'
        WHEN 'TRANSIENT_CONTEXT' THEN f.relevance_anchor_at + interval '10 days'
      END) AS expires_at
  FROM t_athlete_memory_fact f
  WHERE f.status::text = 'ACTIVE' AND f.superseded_by_id IS NULL
    AND f.decay_profile::text <> 'EPISODIC'
    AND (f.valid_until IS NULL OR f.valid_until > CURRENT_TIMESTAMP)
    AND (f.decay_profile::text <> 'ACUTE_RECOVERY' OR f.relevance_anchor_at + interval '72 hours' > CURRENT_TIMESTAMP)
    AND (f.decay_profile::text <> 'TRANSIENT_CONTEXT' OR f.relevance_anchor_at + interval '10 days' > CURRENT_TIMESTAMP)
    AND NOT (f.epistemic_status::text = 'MODEL_INFERRED' AND f.category IN
      ('sleep_quality','sleep_duration','fatigue','recovery','pain','illness','stress','mood','nutrition','hydration'))
), ranked AS (
  SELECT *, row_number() OVER (PARTITION BY user_id, claim_key ORDER BY updated_at DESC, id DESC) AS rank
  FROM eligible
), lines AS (
  SELECT f.user_id, f.id, f.updated_at,
    CASE WHEN f.kind::text = 'GOAL' OR f.category IN ('goal','race_goal') THEN 2
      WHEN f.decay_profile::text = 'STABLE' AND f.kind::text IN ('PREFERENCE','CONSTRAINT') THEN 1
      WHEN f.decay_profile::text = 'STABLE' OR f.kind::text = 'PROFILE' THEN 0 ELSE 3 END AS section,
    '- ' || regexp_replace(btrim(f.claim), '\s+', ' ', 'g') ||
      CASE WHEN f.decay_profile::text = 'STABLE' THEN '' ELSE
        ' _(reported ' || to_char(COALESCE(f.event_start,f.relevance_anchor_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') || ')_' END ||
      CASE WHEN f.valid_from IS NULL THEN '' ELSE ' _(valid from ' || to_char(f.valid_from AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') || ')_' END ||
      CASE WHEN f.expires_at IS NULL THEN '' ELSE ' _(valid until ' || to_char(f.expires_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') || ')_' END ||
      CASE WHEN f.decay_profile::text = 'UNTIL_RESOLVED' AND f.review_after <= CURRENT_TIMESTAMP THEN ' _(status needs confirmation)_' ELSE '' END AS text,
    f.expires_at,
    CASE WHEN f.review_after > CURRENT_TIMESTAMP THEN f.review_after END AS review_after,
    CASE WHEN EXISTS (SELECT 1 FROM eligible d WHERE d.user_id=f.user_id AND d.claim_key=f.claim_key AND d.epistemic_status::text='USER_CONFIRMED')
      THEN '[]'::jsonb ELSE COALESCE((SELECT jsonb_build_array(e.source_message_id)
      FROM eligible d JOIN t_athlete_memory_evidence e ON e.fact_id = d.id AND e.user_id = d.user_id
      WHERE d.user_id = f.user_id AND d.claim_key = f.claim_key
      ORDER BY e.asserted_at DESC, e.created_at DESC, e.id DESC LIMIT 1), '[]'::jsonb) END AS sources
  FROM ranked f WHERE rank = 1
), owners AS (
  SELECT DISTINCT f.user_id, COALESCE(u.preferred_locale,'en') LIKE 'zh%' AS chinese
  FROM t_athlete_memory_fact f JOIN t_user u ON u.id = f.user_id
), sections AS (
  SELECT o.user_id, o.chinese, s.number,
    '## ' || (CASE WHEN o.chinese
      THEN ARRAY['训练背景','长期偏好与日常约束','当前目标','近期情况']
      ELSE ARRAY['Training background','Preferences and regular constraints','Current goals','Recent context'] END)[s.number + 1]
      || E'\n\n' || COALESCE(string_agg(l.text, E'\n' ORDER BY l.updated_at DESC,l.id), '') AS body
  FROM owners o CROSS JOIN generate_series(0,3) AS s(number)
  LEFT JOIN lines l ON l.user_id = o.user_id AND l.section = s.number
  GROUP BY o.user_id,o.chinese,s.number
)
INSERT INTO t_athlete_memory_document(user_id,markdown,timing,provenance,updated_at)
SELECT s.user_id,
  CASE WHEN EXISTS (SELECT 1 FROM lines l WHERE l.user_id=s.user_id)
    THEN '# ' || CASE WHEN s.chinese THEN '运动员记忆' ELSE 'Athlete memory' END || E'\n\n' || string_agg(s.body,E'\n\n' ORDER BY s.number) || E'\n' ELSE '' END,
  COALESCE((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('text',l.text,'validUntil',l.expires_at,'reviewAfter',l.review_after)))
    FROM lines l WHERE l.user_id=s.user_id AND (l.expires_at IS NOT NULL OR l.review_after IS NOT NULL)), '[]'::jsonb),
  COALESCE((SELECT jsonb_agg(jsonb_build_object('text',l.text,'sourceMessageIds',l.sources)) FROM lines l WHERE l.user_id=s.user_id),'[]'::jsonb),
  CURRENT_TIMESTAMP
FROM sections s GROUP BY s.user_id,s.chinese;

-- This is an intentional one-way cutover. No legacy API, audit history or
-- completed extraction decisions remain after current content has been merged.
DELETE FROM t_ai_coach_memory_extraction_job;
DROP TABLE t_athlete_memory_event;
DROP TABLE t_athlete_memory_evidence;
DROP TABLE t_athlete_memory_fact;

DROP TYPE "enum_athlete_memory_kind";
DROP TYPE "enum_athlete_memory_status";
DROP TYPE "enum_athlete_memory_epistemic_status";
DROP TYPE "enum_athlete_memory_time_precision";
DROP TYPE "enum_athlete_memory_decay_profile";
DROP TYPE "enum_athlete_memory_source_type";
DROP TYPE "enum_athlete_memory_event_operation";
