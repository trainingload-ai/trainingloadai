import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import {
  reportServerErrorSafely,
  SERVER_ERROR_REPORTER,
  type ServerErrorReporterPort,
} from '@/observability/server-error-reporter.port';
import { ConfigService } from '@nestjs/config';
import type { ThirdPartyProvider } from '@prisma/client';
import {
  startWorkerPolling,
  WorkerDrainProgress,
} from '@/workers/worker-drain-progress';
import {
  ExternalProviderWebhookInboxService,
  type ExternalProviderWebhookInboxEvent,
} from './external-provider-webhook-inbox.service';
import { ExternalProviderWebhookSignalService } from './external-provider-webhook-signal.service';
import { RuntimeCapabilityService } from '@/runtime-capabilities/runtime-capability.service';

export type ExternalProviderWebhookProcessResult =
  | 'DONE'
  | 'IGNORED'
  | { deferUntil: Date; scopeKey: string };

export type ExternalProviderWebhookHandler<Payload = Record<string, unknown>> =
  {
    provider: ThirdPartyProvider;
    label: string;
    process(
      event: ExternalProviderWebhookInboxEvent<Payload>,
    ): Promise<ExternalProviderWebhookProcessResult>;
  };

const positiveInt = (value: unknown, fallback: number) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : fallback;
};

/**
 * 所有 provider 共用的 webhook inbox 调度器。
 *
 * provider adapter 只处理单条事件；本服务统一负责主动唤醒、轮询兜底、
 * SKIP LOCKED 认领、并发保护以及 DONE / IGNORED / FAILED 状态流转。
 */
@Injectable()
export class ExternalProviderWebhookDispatcherService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(
    ExternalProviderWebhookDispatcherService.name,
  );
  private readonly handlers = new Map<
    ThirdPartyProvider,
    ExternalProviderWebhookHandler<unknown>
  >();
  private readonly draining = new Set<ThirdPartyProvider>();
  private timer: NodeJS.Timeout | null = null;
  private stopping = false;
  private unsubscribeSignal: (() => boolean) | null = null;

  constructor(
    private readonly config: ConfigService,
    private readonly inbox: ExternalProviderWebhookInboxService,
    private readonly signal: ExternalProviderWebhookSignalService,
    @Optional() private readonly capabilities?: RuntimeCapabilityService,
    @Optional()
    @Inject(SERVER_ERROR_REPORTER)
    private readonly errorReporter?: ServerErrorReporterPort,
  ) {}

  onModuleInit() {
    if (this.capabilities?.isEnabled('third-party-sync') === false) {
      this.logger.log('[webhook-dispatcher] capability disabled');
      return;
    }
    this.unsubscribeSignal = this.signal.subscribe((provider) =>
      this.scheduleDrain(provider),
    );
    this.stopping = false;
    this.timer = startWorkerPolling(this.logger, this.pollMs(), () =>
      this.drainAll(),
    );
  }

  onModuleDestroy() {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    this.unsubscribeSignal?.();
  }

  /** 注册 provider 的单事件处理器；同一 provider 只能有一个 adapter。 */
  register<Payload>(handler: ExternalProviderWebhookHandler<Payload>) {
    if (this.handlers.has(handler.provider)) {
      throw new Error(
        `Webhook handler already registered for ${handler.provider}`,
      );
    }
    this.handlers.set(
      handler.provider,
      handler as ExternalProviderWebhookHandler<unknown>,
    );
    if (this.capabilities?.isEnabled('third-party-sync') !== false) {
      this.scheduleDrain(handler.provider);
    }
    return () => this.handlers.delete(handler.provider);
  }

  /** 并行排空当前已注册 provider；provider 内部保持单实例不重叠。 */
  async drainAll() {
    await Promise.all(
      [...this.handlers.keys()].map((provider) => this.drain(provider)),
    );
  }

  private pollMs() {
    return positiveInt(
      this.config.get<number>('thirdPartyWebhookWorker.pollMs'),
      1000,
    );
  }

  private claimOptions() {
    return {
      batchSize: positiveInt(
        this.config.get<number>('thirdPartyWebhookWorker.batchSize'),
        10,
      ),
      maxAttempts: positiveInt(
        this.config.get<number>('thirdPartyWebhookWorker.maxAttempts'),
        8,
      ),
      staleAfterMs: positiveInt(
        this.config.get<number>('thirdPartyWebhookWorker.staleAfterMs'),
        5 * 60_000,
      ),
    };
  }

  private scheduleDrain(provider: ThirdPartyProvider) {
    queueMicrotask(() => {
      void this.drain(provider).catch((error) => {
        this.logger.error(
          `[webhook-dispatcher] provider=${provider} 调度失败: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
        reportServerErrorSafely(this.errorReporter, error, {
          source: 'worker_fatal',
          workerName: 'external-provider-webhook',
          provider: String(provider),
        });
      });
    });
  }

  private async drain(provider: ThirdPartyProvider) {
    const handler = this.handlers.get(provider);
    if (this.stopping || !handler || this.draining.has(provider)) return;
    this.draining.add(provider);
    const { batchSize, ...options } = this.claimOptions();
    const limit = Math.min(100, batchSize);
    try {
      const progress = new WorkerDrainProgress(
        this.logger,
        `${handler.label} Webhook`,
        async () => ({
          remaining: await this.inbox.countOutstanding(provider),
        }),
      );
      // Handlers run serially per provider. Only lease an event once it can
      // start, so a slow predecessor cannot consume its final attempt.
      for (let index = 0; index < limit; index++) {
        if (this.stopping || this.handlers.get(provider) !== handler) return;
        const [event] = await this.inbox.claim<unknown>(provider, {
          ...options,
          batchSize: 1,
        });
        if (!event) return;
        let started = false;
        try {
          await progress.run({
            batchPosition: index + 1,
            batchTotal: limit,
            details: `eventId=${event.id} eventType=${event.event_type}`,
            task: async () => {
              if (this.stopping || this.handlers.get(provider) !== handler)
                return;
              started = true;
              await this.process(handler, event, options.maxAttempts);
            },
          });
        } finally {
          if (!started) await this.inbox.releaseUnstarted([event]);
        }
      }
      if (!this.stopping) this.scheduleDrain(provider);
    } finally {
      this.draining.delete(provider);
    }
  }

  private async process(
    handler: ExternalProviderWebhookHandler<unknown>,
    event: ExternalProviderWebhookInboxEvent<unknown>,
    maxAttempts: number,
  ) {
    try {
      const result = await handler.process(event);
      if (typeof result === 'object') {
        if (!event.locked_at) throw new Error('PROVIDER_DEFER_CLAIM_MISSING');
        await this.inbox.defer({
          id: event.id,
          attempts: event.attempts,
          lockedAt: event.locked_at,
          until: result.deferUntil,
          scopeKey: result.scopeKey,
        });
      } else if (result === 'IGNORED') {
        if (event.locked_at)
          await this.inbox.markIgnored(event.id, {
            attempts: event.attempts,
            lockedAt: event.locked_at,
          });
        else await this.inbox.markIgnored(event.id);
      } else {
        if (event.locked_at)
          await this.inbox.markDone(event.id, {
            attempts: event.attempts,
            lockedAt: event.locked_at,
          });
        else await this.inbox.markDone(event.id);
      }
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : String(error ?? 'unknown');
      try {
        await this.inbox.markFailed({
          id: event.id,
          attempts: event.attempts,
          maxAttempts,
          error,
          ...(event.locked_at ? { lockedAt: event.locked_at } : {}),
        });
      } catch (markError) {
        this.logger.error(
          `[webhook-dispatcher] provider=${handler.provider} event=${event.id} eventType=${event.event_type} attempts=${event.attempts}/${maxAttempts} 状态回写失败: ${
            markError instanceof Error ? markError.message : String(markError)
          }`,
        );
        reportServerErrorSafely(this.errorReporter, markError, {
          source: 'worker_fatal',
          workerName: 'external-provider-webhook',
          provider: String(handler.provider),
          jobId: event.id,
          eventType: event.event_type,
          attempts: event.attempts,
          maxAttempts,
          errorCode: 'WEBHOOK_MARK_FAILED_DB_ERROR',
        });
        throw markError;
      }
      this.logger.warn(
        `[webhook-dispatcher] provider=${handler.provider} event=${event.id} eventType=${event.event_type} attempts=${event.attempts}/${maxAttempts} 处理失败: ${errorMessage}`,
      );
      if (event.attempts >= maxAttempts) {
        reportServerErrorSafely(this.errorReporter, error, {
          source: 'worker_dead',
          workerName: 'external-provider-webhook',
          provider: String(handler.provider),
          jobId: event.id,
          eventType: event.event_type,
          attempts: event.attempts,
          maxAttempts,
        });
      }
    }
  }
}
