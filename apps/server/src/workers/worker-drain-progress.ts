type WorkerLogger = {
  log(message: string): unknown;
  warn(message: string): unknown;
};

export type WorkerQueueSnapshot = {
  remaining: number;
  waiting?: number;
  running?: number;
};

/** Use the same error boundary on startup and on subsequent polls. */
export function startWorkerPolling(
  logger: { error(message: string): unknown },
  pollMs: number,
  drain: () => Promise<void>,
): NodeJS.Timeout {
  const poll = () => {
    void drain().catch((error) => {
      logger.error(
        `Queue drain failed: ${error instanceof Error ? error.name : 'UnknownError'}`,
      );
    });
  };
  const timer = setInterval(poll, pollMs);
  poll();
  return timer;
}

export class WorkerDrainProgress {
  private sequence = 0;
  private completed = 0;
  private opening?: Promise<WorkerQueueSnapshot | null>;

  constructor(
    private readonly logger: WorkerLogger,
    private readonly queueName: string,
    private readonly readSnapshot: () => Promise<WorkerQueueSnapshot>,
  ) {}

  private async snapshot() {
    try {
      return await this.readSnapshot();
    } catch (error) {
      this.logger.warn(
        `[${this.queueName}][drain] Snapshot failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return null;
    }
  }

  private formatSnapshot(snapshot: WorkerQueueSnapshot | null) {
    if (!snapshot) return 'remaining=unknown';
    const breakdown =
      snapshot.waiting != null && snapshot.running != null
        ? ` waiting=${snapshot.waiting} running=${snapshot.running}`
        : '';
    return `remaining=${snapshot.remaining}${breakdown}`;
  }

  /** Only pass jobs leased for currently available execution slots. */
  async runBatch<T>(
    jobs: readonly T[],
    describe: (job: T) => string,
    processJob: (job: T) => Promise<unknown>,
  ) {
    const results = await Promise.allSettled(
      jobs.map((job, index) =>
        this.run({
          batchPosition: index + 1,
          batchTotal: jobs.length,
          details: describe(job),
          task: () => processJob(job),
        }),
      ),
    );
    const failure = results.find((result) => result.status === 'rejected');
    if (failure?.status === 'rejected') throw failure.reason;
  }

  async run<T>(args: {
    batchPosition: number;
    batchTotal: number;
    details: string;
    task: () => Promise<T>;
  }): Promise<T> {
    this.sequence += 1;
    const sequence = this.sequence;
    const progress = `sequence=${sequence} batch=${args.batchPosition}/${args.batchTotal}`;
    // A drain processes one batch at a time. Share its opening snapshot and
    // count completions (not positions) because jobs may finish out of order.
    if (args.batchPosition === 1) {
      this.completed = 0;
      this.opening = this.snapshot();
    }
    const opening = await this.opening;
    const before =
      args.batchPosition === 1
        ? ` ${this.formatSnapshot(opening ?? null)} (includes current job)`
        : '';
    const startedAt = Date.now();
    this.logger.log(
      `[${this.queueName}][drain] Start ${progress}${before} ${args.details}`,
    );

    let returned = false;
    try {
      const result = await args.task();
      returned = true;
      return result;
    } finally {
      const elapsedMs = Date.now() - startedAt;
      this.completed += 1;
      const after =
        this.completed === args.batchTotal
          ? ` ${this.formatSnapshot(await this.snapshot())}`
          : '';
      this.logger.log(
        `[${this.queueName}][drain] End ${progress}${after} result=${returned ? 'RETURNED' : 'THREW'} elapsed=${elapsedMs}ms ${args.details}`,
      );
    }
  }
}
