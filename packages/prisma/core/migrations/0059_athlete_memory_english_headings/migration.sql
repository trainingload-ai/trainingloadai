-- Normalize known generated headings without changing prose or user-edit metadata.
-- Keep exact-line timing and provenance aligned with the current document.
WITH headings(localized, english) AS (
  VALUES
    ('# 运动员记忆', '# Athlete memory'),
    ('## 训练背景', '## Training background'),
    ('## 长期偏好与日常约束', '## Preferences and regular constraints'),
    ('## 当前目标', '## Current goals'),
    ('## 近期情况', '## Recent context')
), normalized AS (
  SELECT d.user_id, d.version,
    COALESCE((SELECT string_agg(COALESCE(h.english, l.text), E'\n' ORDER BY l.position)
      FROM string_to_table(d.markdown, E'\n') WITH ORDINALITY AS l(text, position)
      LEFT JOIN headings h ON h.localized = l.text), '') AS markdown,
    (SELECT COALESCE(jsonb_agg(CASE WHEN h.english IS NULL THEN p.value
      ELSE jsonb_set(p.value, '{text}', to_jsonb(h.english)) END ORDER BY p.position), '[]'::jsonb)
      FROM jsonb_array_elements(d.provenance) WITH ORDINALITY AS p(value, position)
      LEFT JOIN headings h ON h.localized = p.value->>'text') AS provenance,
    (SELECT COALESCE(jsonb_agg(CASE WHEN h.english IS NULL THEN t.value
      ELSE jsonb_set(t.value, '{text}', to_jsonb(h.english)) END ORDER BY t.position), '[]'::jsonb)
      FROM jsonb_array_elements(d.timing) WITH ORDINALITY AS t(value, position)
      LEFT JOIN headings h ON h.localized = t.value->>'text') AS timing
  FROM t_athlete_memory_document d
)
UPDATE t_athlete_memory_document d
SET markdown = n.markdown, provenance = n.provenance, timing = n.timing,
  version = d.version + 1, updated_at = CURRENT_TIMESTAMP
FROM normalized n
WHERE d.user_id = n.user_id AND d.version = n.version
  AND d.markdown IS DISTINCT FROM n.markdown;
