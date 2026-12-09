import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const root = new URL('../migrations/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('manifest.json', root), 'utf8'));

test('merges only current memory per athlete before deleting all legacy memory history', async () => {
  const db = new PGlite();
  try {
    for (const entry of manifest.migrations) {
      if (entry.id === '0058_athlete_memory_document') break;
      if (entry.id === '0007_single_owner') continue;
      await db.exec(await readFile(new URL(entry.file, root), 'utf8'));
    }
    await db.exec(`INSERT INTO t_user(id,name,email,email_verified,created_at,updated_at,preferred_locale) VALUES
      ('a','A','a@fixtures.invalid',true,now(),now(),'zh'),
      ('b','B','b@fixtures.invalid',true,now(),now(),'en');
      INSERT INTO t_ai_coach_session(user_id,id,updated_at) VALUES ('a','session',now());
      INSERT INTO t_ai_coach_message(id,user_id,session_id,role,content,sequence) VALUES ('source','a','session','USER','I prefer mornings',1),('source-b','a','session','USER','I still prefer mornings',2);`);
    const rows = [
      ['one','a','Prefers morning training','PREFERENCE','training_preference','ACTIVE','STABLE',null,null,0],
      ['duplicate','a','Prefers morning training','PREFERENCE','training_preference','ACTIVE','STABLE',null,null,0],
      ['confirmed','a','User corrected availability','PREFERENCE','schedule_constraint','ACTIVE','STABLE',null,null,0],
      ['old','a','Previously preferred evenings','PREFERENCE','training_preference','SUPERSEDED','STABLE',null,null,0],
      ['withdrawn','a','Withdrawn private fact','OBSERVATION','general_context','RETRACTED','STABLE',null,null,0],
      ['expired','a','Trip finished','CONSTRAINT','travel','ACTIVE','UNTIL_DATE',-1,null,0],
      ['travel','a','Away this week','CONSTRAINT','travel','ACTIVE','UNTIL_DATE',3,null,0],
      ['pain','a','Foot pain reported earlier','OBSERVATION','pain','ACTIVE','UNTIL_RESOLVED',null,-1,14],
      ['sleep','a','Poor sleep 20 days ago','OBSERVATION','sleep_quality','ACTIVE','ACUTE_RECOVERY',null,null,20],
      ['other','b','Prefers morning training','PREFERENCE','training_preference','ACTIVE','STABLE',null,null,0],
    ];
    for (const [id,userId,claim,kind,category,status,decay,until,review,age] of rows) {
      await db.query(`INSERT INTO t_athlete_memory_fact(id,user_id,claim,kind,category,status,epistemic_status,
        confidence,time_precision,timezone,decay_profile,relevance_anchor_at,valid_until,review_after,updated_at)
        VALUES ($1,$2,$3,$4,$5,$6,'USER_ASSERTED',0.95,'UNKNOWN','UTC',$7,now()-$10*interval '1 day',
          CASE WHEN $8::int IS NULL THEN NULL ELSE now()+$8*interval '1 day' END,
          CASE WHEN $9::int IS NULL THEN NULL ELSE now()+$9*interval '1 day' END,now())`,
        [id,userId,claim,kind,category,status,decay,until,review,age]);
    }
    await db.exec(`UPDATE t_athlete_memory_fact SET epistemic_status='USER_CONFIRMED' WHERE id='confirmed';
      INSERT INTO t_athlete_memory_evidence(id,user_id,fact_id,source_type,source_message_id,asserted_at,source_hash)
      VALUES ('e','a','one','AI_COACH_MESSAGE','source',now(),repeat('a',64)),
        ('confirmed-e','a','confirmed','AI_COACH_MESSAGE','source',now(),repeat('b',64)),
        ('new-e','a','duplicate','AI_COACH_MESSAGE','source-b',now()+interval '1 second',repeat('c',64));`);
    await db.exec(await readFile(new URL('0058_athlete_memory_document/migration.sql', root), 'utf8'));
    const { rows: documents } = await db.query('SELECT * FROM t_athlete_memory_document ORDER BY user_id');
    assert.equal(documents.length, 2);
    const a = documents[0];
    assert.equal(a.markdown.match(/Prefers morning training/g)?.length, 1);
    assert.match(a.markdown, /长期偏好与日常约束/);
    assert.match(a.markdown, /Away this week/);
    assert.match(a.markdown, /Foot pain reported earlier.*status needs confirmation/);
    assert.doesNotMatch(a.markdown, /Previously|Withdrawn|Trip finished|Poor sleep/);
    assert.ok(a.timing.some((rule) => rule.text.includes('Away this week') && rule.validUntil));
    assert.ok(a.provenance.some((line) => line.text.includes('Prefers morning') && line.sourceMessageIds.length === 1 && line.sourceMessageIds.includes('source-b')));
    assert.deepEqual(a.provenance.find((line) => line.text.includes('User corrected availability')).sourceMessageIds, []);
    assert.doesNotMatch(documents[1].markdown, /Foot pain|Away this week/);
    const { rows: tables } = await db.query(`SELECT to_regclass('t_athlete_memory_fact') AS fact,
      to_regclass('t_athlete_memory_evidence') AS evidence, to_regclass('t_athlete_memory_event') AS event`);
    assert.deepEqual(tables[0], { fact: null, evidence: null, event: null });

    // The forward-only language correction preserves content and line metadata.
    a.provenance.push({ text: '# 运动员记忆', sourceMessageIds: [] });
    await db.query('UPDATE t_athlete_memory_document SET provenance=$1 WHERE user_id=$2', [JSON.stringify(a.provenance), 'a']);
    const editedAt = new Date('2026-12-09T01:00:00Z');
    const userMarkdown = '# 运动员记忆\n\n## 当前目标\n\n- 用户亲自补充的内容';
    await db.query('UPDATE t_athlete_memory_document SET markdown=$1,user_edited_at=$2 WHERE user_id=$3', [userMarkdown, editedAt, 'b']);
    const correction = await readFile(new URL('0059_athlete_memory_english_headings/migration.sql', root), 'utf8');
    await db.exec(correction);
    const { rows: corrected } = await db.query('SELECT * FROM t_athlete_memory_document ORDER BY user_id');
    assert.match(corrected[0].markdown, /^# Athlete memory\n/);
    for (const heading of ['Training background', 'Preferences and regular constraints', 'Current goals', 'Recent context']) {
      assert.ok(corrected[0].markdown.includes(`## ${heading}`));
    }
    assert.deepEqual(corrected[0].timing, a.timing);
    assert.deepEqual(corrected[0].provenance, a.provenance.map((line) => ({ ...line, text: line.text === '# 运动员记忆' ? '# Athlete memory' : line.text })));
    assert.deepEqual(corrected[0].markdown.split('\n').filter((line) => line.startsWith('- ')), a.markdown.split('\n').filter((line) => line.startsWith('- ')));
    assert.equal(corrected[0].version, a.version + 1);
    assert.equal(corrected[1].markdown, '# Athlete memory\n\n## Current goals\n\n- 用户亲自补充的内容');
    assert.equal(new Date(corrected[1].user_edited_at).getTime(), editedAt.getTime());
    await db.exec(correction);
    assert.deepEqual((await db.query('SELECT * FROM t_athlete_memory_document ORDER BY user_id')).rows, corrected);
  } finally { await db.close(); }
});
