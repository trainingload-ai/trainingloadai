import { describe, expect, it } from '@jest/globals';
import { execFileSync } from 'node:child_process';
import { ActivityTimelineRepairService } from '../activity-timeline-repair.service';

describe('activity context version repair scan', () => {
  it('finds old complete snapshots while leaving current snapshots alone', async () => {
    // Execute PGlite outside Jest's VM, as in the existing SQL contract tests.
    const runQuery = (sql: string, values: unknown[]) => {
      const output = execFileSync(
        process.execPath,
        [
          '-e',
          `
        process.env.TZ = 'UTC';
        const { PGlite } = require(process.argv[1]);
        const fs = require('node:fs');
        (async () => {
          const db = await PGlite.create();
          try {
            await db.exec(\`
        CREATE TABLE t_activity (
          id integer PRIMARY KEY, user_id text, start_time timestamp,
          state integer DEFAULT 1, processing_status text DEFAULT 'READY',
          ready_at timestamp, e_ftp float, e_cp float
        );
        CREATE TABLE t_activity_fitness_metrics_snapshot (
          activity_id integer, resolution_version integer,
          calculation_fingerprint text DEFAULT 'calculation',
          input_fingerprint text DEFAULT 'input',
          input_dimension_fingerprints jsonb DEFAULT '{}',
          context_fingerprint text DEFAULT 'context',
          analysis_config_fingerprint text DEFAULT 'config',
          resolved_load_sources jsonb DEFAULT '["POWER"]',
          pmc_local_date text DEFAULT '2026-01-01', ftp_value float, cp_value float
        );
        INSERT INTO t_activity (id, user_id, start_time) VALUES
          (42, 'old-context-user', '2026-01-01 10:00:00'),
          (43, 'current-context-user', '2026-01-01 10:00:00');
        INSERT INTO t_activity_fitness_metrics_snapshot (activity_id, resolution_version)
          VALUES (42, 5), (43, 6);
            \`);
            const input = JSON.parse(fs.readFileSync(0, 'utf8'));
            console.log(JSON.stringify((await db.query(input.sql, input.values)).rows));
          } finally { await db.close(); }
        })().catch(error => { console.error(error); process.exitCode = 1; });
      `,
          require.resolve('@electric-sql/pglite'),
        ],
        {
          input: JSON.stringify({ sql, values }),
          encoding: 'utf8',
          timeout: 25_000,
        },
      );
      return (JSON.parse(output) as Array<{ effective_from: string }>).map(
        (row) => ({
          ...row,
          effective_from: new Date(row.effective_from),
        }),
      );
    };
    const service = new ActivityTimelineRepairService(
      {
        $queryRaw: async (
          strings: TemplateStringsArray,
          ...values: unknown[]
        ) => {
          if (!strings.join('').includes('SNAPSHOT_V4_OR_CAUSAL_INPUT_MISSING'))
            return [];
          const sql = strings.reduce(
            (out, part, index) => out + (index ? `$${index}` : '') + part,
            '',
          );
          return runQuery(sql, values);
        },
      } as never,
      {} as never,
      { findMany: async () => [] } as never,
    );

    expect(await service.scan()).toEqual([
      {
        userId: 'old-context-user',
        effectiveFrom: new Date('2026-01-01T10:00:00Z'),
        activityIds: [42],
        affectedActivities: 1,
        reasons: ['SNAPSHOT_V4_OR_CAUSAL_INPUT_MISSING'],
      },
    ]);
  }, 30_000);
});
