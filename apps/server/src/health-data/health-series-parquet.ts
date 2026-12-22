import type { HealthSeriesFile } from '@prisma/client';

const sqlString = (s: string) => `'${s.replace(/'/g, "''")}'`;

/**
 * A shared object can outlive individual snapshot manifests. Join on both
 * path and snapshot so replacing one snapshot never resurrects its old rows.
 * v1 objects contain exactly one partition and have no snapshot column.
 */
export function healthSeriesParquetScan(
  files: readonly Pick<
    HealthSeriesFile,
    'parquetPath' | 'snapshotId' | 'parquetSchemaVersion'
  >[],
  localPaths: ReadonlyMap<string, string>,
) {
  const paths = [...localPaths.values()].map(sqlString).join(', ');
  const shared = files.some((file) => file.parquetSchemaVersion === 'v2');
  const manifest = files
    .map((file, index) => {
      const owner =
        file.parquetSchemaVersion === 'v2'
          ? sqlString(file.snapshotId)
          : 'NULL::VARCHAR';
      return `(${sqlString(localPaths.get(file.parquetPath)!)}, ${owner}, ${index})`;
    })
    .join(', ');
  return `(
    SELECT p.*, m.file_order
    FROM read_parquet([${paths}], union_by_name=true, filename=true) AS p
    JOIN (VALUES ${manifest}) AS m(path, owner_id, file_order)
    ON p.filename = m.path
    ${shared ? 'AND p.snapshot_id IS NOT DISTINCT FROM m.owner_id' : ''}
  )`;
}
