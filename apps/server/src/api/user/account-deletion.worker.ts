import {
  Injectable,
  Inject,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';

import { PrismaService } from '@/prisma/prisma.service';
import type { Prisma } from '@prisma/client';
import { UserQueryService } from './user-query.service';
import { STORAGE_PORT, type StoragePort } from '@/storage/storage.port';
import { WorkerDrainProgress } from '@/workers/worker-drain-progress';

import { decryptAccountDeletionValue } from './account-deletion-crypto';
import {
  AccountDeletionService,
  type AccountDeletionStorageManifest,
} from './account-deletion.service';
import {
  ACCOUNT_PROVIDER_CLEANUP,
  type AccountProviderCleanup,
} from './account-provider-lifecycle.port';
import { RuntimeCapabilityService } from '@/runtime-capabilities/runtime-capability.service';
import { getAccountDeletionNotifier } from './account-deletion-notifier.port';
import {
  ACCOUNT_DELETION_LOCAL_DATA,
  type AccountDeletionLocalData,
} from '@/account-lifecycle/account-deletion-local-data.port';

type ClaimedJob = {
  id: string;
  userId: string | null;
  subjectHash: string;
  lockToken: string;
  resumeStage: 'REVOKING_PROVIDERS' | 'DELETING_STORAGE' | 'PURGING_DATABASE';
};

type StoredJob = ClaimedJob & {
  attempts: number;
  maxAttempts: number;
  storageManifest: AccountDeletionStorageManifest;
  notificationEmailCiphertext: string;
  notificationLocale: string;
};

export const ACCOUNT_DELETION_DEFAULT_MAX_ATTEMPTS = 10;
export const ACCOUNT_DELETION_LEASE_EXPIRED_CODE = 'LEASE_EXPIRED_MAX_ATTEMPTS';
const ACCOUNT_DELETION_LEASE_EXPIRED_DETAIL =
  'Account deletion worker lease expired after exhausting max attempts';

export class AccountDeletionLeaseLostError extends Error {
  constructor(jobId: string) {
    super(`Account deletion lease lost for job ${jobId}`);
    this.name = 'AccountDeletionLeaseLostError';
  }
}

@Injectable()
export class AccountDeletionWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AccountDeletionWorker.name);
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private stopping = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly deletion: AccountDeletionService,
    @Inject(ACCOUNT_PROVIDER_CLEANUP)
    private readonly providerCleanup: AccountProviderCleanup,
    @Inject(STORAGE_PORT) private readonly storage: StoragePort,
    private readonly users: UserQueryService,
    private readonly capabilities: RuntimeCapabilityService,
    @Inject(ACCOUNT_DELETION_LOCAL_DATA)
    private readonly deploymentLocalData: AccountDeletionLocalData,
  ) {}

  onModuleInit() {
    if (this.config.get<boolean>('accountDeletionWorker.enabled') === false) {
      return;
    }
    const pollMs =
      this.config.get<number>('accountDeletionWorker.pollMs') ?? 1000;
    this.timer = setInterval(() => void this.drain(), pollMs);
    void this.drain();
  }

  onModuleDestroy() {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private async drain() {
    if (this.running || this.stopping) return;
    this.running = true;
    try {
      const batchSize =
        this.config.get<number>('accountDeletionWorker.batchSize') ?? 1;
      const jobs = await this.claim(Math.max(1, batchSize));
      const progress = new WorkerDrainProgress(
        this.logger,
        '账户删除队列',
        async () => ({
          remaining: await this.prisma.accountDeletionJob.count({
            where: {
              status: { notIn: ['COMPLETED', 'MANUAL_REVIEW'] },
            },
          }),
        }),
      );
      await Promise.all(
        jobs.map((job, index) =>
          progress.run({
            batchPosition: index + 1,
            batchTotal: jobs.length,
            details: `任务ID=${job.id} 恢复阶段=${job.resumeStage}`,
            task: () => this.process(job),
          }),
        ),
      );
    } catch (error) {
      this.logger.error(
        `Account deletion worker drain failed: ${
          error instanceof Error ? error.stack : String(error)
        }`,
      );
    } finally {
      this.running = false;
    }
  }

  private async reapExhaustedExpiredLeases(): Promise<number> {
    const escalated = await this.prisma.$queryRawUnsafe<
      Array<{
        id: string;
        resume_stage: ClaimedJob['resumeStage'];
        attempts: number;
        max_attempts: number;
      }>
    >(
      `
      WITH expired AS (
        SELECT id
        FROM t_account_deletion_job
        WHERE (
          status IN ('REVOKING_PROVIDERS', 'DELETING_STORAGE', 'PURGING_DATABASE')
          AND (lease_expires_at IS NULL OR lease_expires_at <= (NOW() AT TIME ZONE 'UTC'))
          AND attempts + 1 >= COALESCE(max_attempts, $1)
        ) OR (
          status IN ('QUEUED', 'RETRY_WAIT')
          AND available_at <= (NOW() AT TIME ZONE 'UTC')
          AND attempts >= COALESCE(max_attempts, $1)
        )
        ORDER BY requested_at ASC
        LIMIT 50
        FOR UPDATE SKIP LOCKED
      )
      UPDATE t_account_deletion_job j
      SET status = 'MANUAL_REVIEW',
          attempts = CASE
            WHEN j.status IN ('REVOKING_PROVIDERS', 'DELETING_STORAGE', 'PURGING_DATABASE')
            THEN j.attempts + 1
            ELSE j.attempts
          END,
          lease_expires_at = NULL,
          lock_token = NULL,
          last_error_code = $2,
          last_error_detail = $3,
          updated_at = (NOW() AT TIME ZONE 'UTC')
      FROM expired
      WHERE j.id = expired.id
      RETURNING j.id, j.resume_stage, j.attempts::int AS attempts, COALESCE(j.max_attempts, $1)::int AS max_attempts
      `,
      ACCOUNT_DELETION_DEFAULT_MAX_ATTEMPTS,
      ACCOUNT_DELETION_LEASE_EXPIRED_CODE,
      ACCOUNT_DELETION_LEASE_EXPIRED_DETAIL,
    );
    for (const row of escalated) {
      this.logger.error(
        `Account deletion escalated to MANUAL_REVIEW after expired lease request=${row.id} stage=${row.resume_stage} attempts=${Number(row.attempts)}/${Number(row.max_attempts)} code=${ACCOUNT_DELETION_LEASE_EXPIRED_CODE}`,
      );
    }
    return escalated.length;
  }

  private async claim(batchSize: number): Promise<ClaimedJob[]> {
    await this.reapExhaustedExpiredLeases();
    const leaseMs =
      this.config.get<number>('accountDeletionWorker.leaseMs') ?? 300_000;
    const lockToken = randomUUID();
    const rows = await this.prisma.$queryRawUnsafe<
      Array<{
        id: string;
        user_id: string | null;
        subject_hash: string;
        lock_token: string;
        resume_stage: ClaimedJob['resumeStage'];
      }>
    >(
      `
      WITH picked AS (
        SELECT id
        FROM t_account_deletion_job
        WHERE (
          (
            status IN ('QUEUED', 'RETRY_WAIT')
            AND available_at <= (NOW() AT TIME ZONE 'UTC')
            AND (lease_expires_at IS NULL OR lease_expires_at <= (NOW() AT TIME ZONE 'UTC'))
            AND attempts < COALESCE(max_attempts, $4)
          )
          OR (
            status IN ('REVOKING_PROVIDERS', 'DELETING_STORAGE', 'PURGING_DATABASE')
            AND (lease_expires_at IS NULL OR lease_expires_at <= (NOW() AT TIME ZONE 'UTC'))
            AND attempts + 1 < COALESCE(max_attempts, $4)
          )
        )
        ORDER BY requested_at ASC
        LIMIT $1
        FOR UPDATE SKIP LOCKED
      )
      UPDATE t_account_deletion_job j
      SET status = j.resume_stage::text::enum_account_deletion_job_status,
          attempts = CASE
            WHEN j.status IN ('REVOKING_PROVIDERS', 'DELETING_STORAGE', 'PURGING_DATABASE')
            THEN j.attempts + 1
            ELSE j.attempts
          END,
          lock_token = $2,
          lease_expires_at = (NOW() AT TIME ZONE 'UTC') + ($3 * INTERVAL '1 millisecond'),
          started_at = COALESCE(j.started_at, (NOW() AT TIME ZONE 'UTC')),
          updated_at = (NOW() AT TIME ZONE 'UTC')
      FROM picked
      WHERE j.id = picked.id
      RETURNING j.id, j.user_id, j.subject_hash, j.lock_token, j.resume_stage
      `,
      batchSize,
      lockToken,
      leaseMs,
      ACCOUNT_DELETION_DEFAULT_MAX_ATTEMPTS,
    );
    return rows.map((row) => ({
      id: row.id,
      userId: row.user_id,
      subjectHash: row.subject_hash,
      lockToken: row.lock_token,
      resumeStage: row.resume_stage,
    }));
  }

  private async process(claim: ClaimedJob) {
    const job = (await this.prisma.accountDeletionJob.findFirst({
      where: { id: claim.id, lockToken: claim.lockToken },
    })) as unknown as StoredJob | null;
    if (!job) return;
    try {
      if (job.resumeStage === 'REVOKING_PROVIDERS') {
        if (job.userId) {
          await this.providerCleanup.revokeAndDisconnect(
            job.userId,
            job.subjectHash,
          );
        }
        await this.advance(job, 'DELETING_STORAGE');
        job.resumeStage = 'DELETING_STORAGE';
      }
      if (job.resumeStage === 'DELETING_STORAGE') {
        await this.deleteStorage(job);
        await this.advance(job, 'PURGING_DATABASE');
        job.resumeStage = 'PURGING_DATABASE';
      }
      if (job.resumeStage === 'PURGING_DATABASE') {
        await this.purgeDatabase(job);
      }
    } catch (error) {
      if (error instanceof AccountDeletionLeaseLostError) {
        this.logger.warn(
          `Account deletion lease lost; aborting stale worker request=${job.id} stage=${job.resumeStage}`,
        );
        return;
      }
      await this.retryOrEscalate(job, error);
    }
  }

  private leaseMs() {
    return this.config.get<number>('accountDeletionWorker.leaseMs') ?? 300_000;
  }

  private async advance(job: StoredJob, stage: ClaimedJob['resumeStage']) {
    const now = new Date();
    const updated = await this.prisma.accountDeletionJob.updateMany({
      where: {
        id: job.id,
        lockToken: job.lockToken,
        leaseExpiresAt: { gt: now },
      },
      data: {
        status: stage,
        resumeStage: stage,
        availableAt: now,
        leaseExpiresAt: new Date(now.getTime() + this.leaseMs()),
        lastErrorCode: null,
        lastErrorDetail: null,
      },
    });
    if (updated.count !== 1) {
      throw new AccountDeletionLeaseLostError(job.id);
    }
  }

  private async deleteStorage(job: StoredJob) {
    let manifest = this.normalizeManifest(job.storageManifest);
    if (job.userId) {
      const current = await this.deletion.collectStorageManifest(
        this.prisma,
        job.userId,
      );
      manifest = this.mergeManifests(manifest, current);
      await this.persistManifest(job, manifest);
    }

    for (const bucket of ['private', 'public'] as const) {
      while (manifest[bucket].length) {
        const key = manifest[bucket][0];
        await this.storage.deleteFile(key, bucket);
        manifest[bucket] = manifest[bucket].slice(1);
        await this.persistManifest(job, manifest);
      }
    }
  }

  private async persistManifest(
    job: StoredJob,
    manifest: AccountDeletionStorageManifest,
  ) {
    const now = new Date();
    const updated = await this.prisma.accountDeletionJob.updateMany({
      where: {
        id: job.id,
        lockToken: job.lockToken,
        leaseExpiresAt: { gt: now },
      },
      data: {
        storageManifest: manifest,
        leaseExpiresAt: new Date(now.getTime() + this.leaseMs()),
      },
    });
    if (updated.count !== 1) {
      throw new AccountDeletionLeaseLostError(job.id);
    }
  }

  private async assertPurgeLeaseInTx(
    tx: Prisma.TransactionClient,
    job: StoredJob,
  ) {
    if (typeof tx.$queryRawUnsafe === 'function') {
      const rows = await tx.$queryRawUnsafe<Array<{ id: string }>>(
        `
        WITH locked AS (
          SELECT id
          FROM t_account_deletion_job
          WHERE id = $1
            AND lock_token = $2
            AND status = 'PURGING_DATABASE'
            AND lease_expires_at > (NOW() AT TIME ZONE 'UTC')
          FOR UPDATE
        )
        UPDATE t_account_deletion_job j
        SET lease_expires_at = (NOW() AT TIME ZONE 'UTC') + ($3 * INTERVAL '1 millisecond'),
            updated_at = (NOW() AT TIME ZONE 'UTC')
        FROM locked
        WHERE j.id = locked.id
        RETURNING j.id
        `,
        job.id,
        job.lockToken,
        this.leaseMs(),
      );
      if (rows.length !== 1) {
        throw new AccountDeletionLeaseLostError(job.id);
      }
      return;
    }
    const now = new Date();
    const updated = await tx.accountDeletionJob.updateMany({
      where: {
        id: job.id,
        lockToken: job.lockToken,
        status: 'PURGING_DATABASE',
        leaseExpiresAt: { gt: now },
      },
      data: {
        leaseExpiresAt: new Date(now.getTime() + this.leaseMs()),
      },
    });
    if (updated.count !== 1) {
      throw new AccountDeletionLeaseLostError(job.id);
    }
  }

  private normalizeManifest(value: unknown): AccountDeletionStorageManifest {
    const manifest = (value ?? {}) as Partial<AccountDeletionStorageManifest>;
    return {
      private: Array.isArray(manifest.private)
        ? manifest.private.filter(
            (key): key is string => typeof key === 'string',
          )
        : [],
      public: Array.isArray(manifest.public)
        ? manifest.public.filter(
            (key): key is string => typeof key === 'string',
          )
        : [],
    };
  }

  private mergeManifests(
    first: AccountDeletionStorageManifest,
    second: AccountDeletionStorageManifest,
  ) {
    return {
      private: [...new Set([...first.private, ...second.private])].sort(),
      public: [...new Set([...first.public, ...second.public])].sort(),
    };
  }

  private async purgeDatabase(job: StoredJob) {
    if (job.userId) {
      await this.prisma.$transaction(async (tx) => {
        await this.assertPurgeLeaseInTx(tx, job);
        await this.deploymentLocalData.beforeUserDeletion({
          tx,
          userId: job.userId!,
        });
        await this.users.users(tx).deleteMany({ where: { id: job.userId! } });
      });
    } else {
      const now = new Date();
      const kept = await this.prisma.accountDeletionJob.updateMany({
        where: {
          id: job.id,
          lockToken: job.lockToken,
          status: 'PURGING_DATABASE',
          leaseExpiresAt: { gt: now },
        },
        data: {
          leaseExpiresAt: new Date(now.getTime() + this.leaseMs()),
        },
      });
      if (kept.count !== 1) {
        throw new AccountDeletionLeaseLostError(job.id);
      }
    }

    await this.sendCompletionEmail(job);

    await this.prisma.accountDeletionJob.updateMany({
      where: { id: job.id, lockToken: job.lockToken },
      data: {
        status: 'COMPLETED',
        completedAt: new Date(),
        userId: null,
        storageManifest: { private: [], public: [] },
        providerManifest: {},
        extensionSnapshot: {},
        notificationEmailCiphertext: '',
        leaseExpiresAt: null,
        lockToken: null,
        lastErrorCode: null,
        lastErrorDetail: null,
      },
    });
  }

  private async sendCompletionEmail(job: StoredJob) {
    if (
      !job.notificationEmailCiphertext ||
      this.capabilities.isEnabled('mail') === false
    )
      return;
    const email = decryptAccountDeletionValue(job.notificationEmailCiphertext);
    await getAccountDeletionNotifier()?.notifyCompletion({
      email,
      locale: job.notificationLocale,
    });
  }

  private async retryOrEscalate(job: StoredJob, error: unknown) {
    const attempts = job.attempts + 1;
    const detail = error instanceof Error ? error.message : String(error);
    const manualReview = attempts >= job.maxAttempts;
    const delayMs = Math.min(6 * 60 * 60_000, 2 ** attempts * 30_000);
    await this.prisma.accountDeletionJob.updateMany({
      where: { id: job.id, lockToken: job.lockToken },
      data: {
        attempts,
        status: manualReview ? 'MANUAL_REVIEW' : 'RETRY_WAIT',
        availableAt: new Date(Date.now() + delayMs),
        leaseExpiresAt: null,
        lockToken: null,
        lastErrorCode:
          error instanceof Error ? error.name : 'ACCOUNT_DELETION_ERROR',
        lastErrorDetail: detail.slice(0, 4000),
      },
    });
    const method = manualReview ? 'error' : 'warn';
    this.logger[method](
      `Account deletion ${
        manualReview ? 'requires manual review' : 'will retry'
      } request=${job.id} stage=${job.resumeStage} attempts=${attempts}: ${detail}`,
    );
  }
}
