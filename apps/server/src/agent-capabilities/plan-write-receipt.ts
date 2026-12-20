import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import type { PrismaService } from '@/prisma/prisma.service';
import {
  CapabilityError,
  type AgentCapabilityContext,
} from './capability.types';

const digest = (value: unknown) =>
  createHash('sha256')
    .update(
      JSON.stringify(value, (_, item) =>
        item && typeof item === 'object' && !Array.isArray(item)
          ? Object.fromEntries(
              Object.keys(item)
                .sort()
                .map((key) => [key, item[key]]),
            )
          : item,
      ),
    )
    .digest('hex');

// Inputs have already passed the strict tool schema, including its defaults.
// A rate limit explicitly rejects delivery. A generic retryable error (such
// as a timeout) does not tell us whether the provider applied the write.
function failedDeliveries(
  input: Record<string, unknown>,
  output: Record<string, unknown>,
  fingerprint: (input: unknown) => string,
) {
  if (!Array.isArray(output.items)) return [];
  const {
    providers: _providers,
    workoutIds: _ids,
    workouts,
    ...options
  } = input;
  return output.items.flatMap((item) => {
    if (
      item.status !== 'failed' ||
      item.error?.code !== 'PROVIDER_RATE_LIMITED' ||
      !item.error.retryable ||
      !item.provider
    )
      return [];
    const target =
      item.clientWorkoutKey && Array.isArray(workouts)
        ? {
            workouts: (workouts as { clientWorkoutKey: string }[]).filter(
              (workout) => workout.clientWorkoutKey === item.clientWorkoutKey,
            ),
          }
        : { workoutIds: [item.workoutId] };
    return [
      {
        hash: fingerprint({
          ...options,
          ...target,
          providers: [item.provider],
        }),
        after: Date.now() + (item.error.retry_after_seconds ?? 0) * 1000,
      },
    ];
  });
}

export async function runPlanWriteOnce(
  prisma: PrismaService,
  context: AgentCapabilityContext,
  toolName: string,
  input: Record<string, unknown>,
  write: () => Promise<Record<string, unknown>>,
) {
  const { userId } = context;
  const store = prisma.mcpWriteReceipt;
  const keyHash = digest(input.idempotencyKey);
  const fingerprint = (args: unknown) =>
    digest([context.clientId, context.authMethod, args]);
  const payloadHash = fingerprint(input);

  // Commit the claim before the first side effect. A process can die between
  // delivery and acknowledgement, so an unresolved claim must fail closed.
  const claim = async (
    key: string,
    retry: boolean,
  ): Promise<Record<string, unknown>> => {
    const id = { userId, toolName, keyHash: key };
    const where = { userId_toolName_keyHash: id };
    const reserved = await store.createMany({
      data: [{ ...id, payloadHash }],
      skipDuplicates: true,
    });
    if (!reserved.count) {
      const previous = await store.findUniqueOrThrow({ where });
      if (!previous.receipt) {
        throw new CapabilityError(
          'CONFLICT',
          'The previous write is pending or its outcome is unknown. Check the plan and delivery status before taking any further action.',
        );
      }
      const { output, retries } = previous.receipt as {
        output: Record<string, unknown>;
        retries: { hash: string; after: number }[];
      };
      const permitted = retries.find((item) => item.hash === payloadHash);
      if (permitted && permitted.after > Date.now()) return output;
      if (previous.payloadHash !== payloadHash) {
        if (!retry && permitted) {
          return claim(digest([key, payloadHash]), true);
        }
        throw new CapabilityError(
          'CONFLICT',
          'This idempotencyKey belongs to a different request. Check the original result. Use a new key only for a new, confirmed action.',
        );
      }
      if (!permitted) return output;

      // The caller retried a single, explicitly retryable failure. Never
      // resubmit a mixed batch, or race another caller for the same item.
      const claimed = await store.updateMany({
        where: { ...id, receipt: { equals: previous.receipt } },
        data: { receipt: Prisma.DbNull },
      });
      if (!claimed.count) {
        throw new CapabilityError(
          'CONFLICT',
          'Check the delivery status before retrying.',
        );
      }
    }

    const output = await write();
    const retries = failedDeliveries(input, output, fingerprint);
    await store.update({
      where,
      data: { receipt: { output, retries } as Prisma.InputJsonValue },
    });
    return output;
  };

  return claim(keyHash, false);
}
