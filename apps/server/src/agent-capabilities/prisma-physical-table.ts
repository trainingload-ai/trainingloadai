import { Prisma } from '@prisma/client';

const SAFE_TABLE_NAME = /^[a-z0-9_]+$/;

/**
 * Resolves the physical PostgreSQL table name for a Prisma model at runtime.
 * Public Core uses neutral names (`t_mcp_*`, `t_workout_delivery_*`), while
 * Managed Cloud maps those same models to `t_managed_*` via `@@map(...)`.
 */
export function resolvePrismaPhysicalTableName(
  modelName: string,
  fallbackTableName: string,
): string {
  const models = Prisma.dmmf?.datamodel?.models;
  const model = Array.isArray(models)
    ? models.find((entry) => entry.name === modelName)
    : undefined;
  const tableName = model?.dbName ?? fallbackTableName;
  if (!SAFE_TABLE_NAME.test(tableName)) {
    throw new Error(`Unsafe Prisma table name resolved for ${modelName}`);
  }
  return tableName;
}

export function prismaPhysicalTable(
  modelName: string,
  fallbackTableName: string,
): Prisma.Sql {
  return Prisma.raw(`"${resolvePrismaPhysicalTableName(modelName, fallbackTableName)}"`);
}
