import { describe, expect, it, jest } from '@jest/globals';
import { WorkerDrainProgress } from '../../worker-drain-progress';

describe('WorkerDrainProgress', () => {
  it('logs a stable drain sequence and refreshed queue snapshots', async () => {
    const snapshots = [
      { remaining: 5, waiting: 4, running: 1 },
      { remaining: 4, waiting: 4, running: 0 },
    ];
    const log = jest.fn();
    const progress = new WorkerDrainProgress(
      { log, warn: jest.fn() },
      'test',
      jest.fn(async () => snapshots.shift()!),
    );

    await progress.run({
      batchPosition: 1,
      batchTotal: 1,
      details: 'jobId=job-1',
      task: jest.fn(async () => undefined),
    });

    expect(log).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining(
        '[test][drain] Start sequence=1 batch=1/1 remaining=5 waiting=4 running=1 (includes current job)',
      ),
    );
    expect(log).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining(
        '[test][drain] End sequence=1 batch=1/1 remaining=4 waiting=4 running=0 result=RETURNED',
      ),
    );
  });

  it('counts the queue only at batch boundaries, including out-of-order completions', async () => {
    const count = jest.fn(async () => ({ remaining: 18 }));
    const progress = new WorkerDrainProgress(
      { log: jest.fn(), warn: jest.fn() },
      'queue',
      count,
    );
    const run = (batchPosition: number, task = async () => {}) =>
      progress.run({
        batchTotal: 10,
        batchPosition,
        details: '',
        task,
      });
    for (let i = 1; i <= 10; i += 1) await run(i);
    expect(count).toHaveBeenCalledTimes(2);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const first = run(1, () => gate);
    await Promise.all(Array.from({ length: 9 }, (_, i) => run(i + 2)));
    expect(count).toHaveBeenCalledTimes(3);
    release();
    await first;
    expect(count).toHaveBeenCalledTimes(4);
  });

  it('holds the batch open until every started task settles, even after a rejection', async () => {
    const progress = new WorkerDrainProgress(
      { log: jest.fn(), warn: jest.fn() },
      'queue',
      async () => ({ remaining: 0 }),
    );
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const finished: string[] = [];
    const batch = progress
      .runBatch(['first', 'second'], String, async (job) => {
        if (job === 'first') throw new Error('write failed');
        await gate;
        finished.push(job);
      })
      .catch((error: Error) => {
        finished.push(error.message);
      });
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(finished).toEqual([]);
    release();
    await batch;
    expect(finished).toEqual(['second', 'write failed']);
  });

  it('does not block a job when progress counting fails', async () => {
    const task = jest.fn(async () => undefined);
    const warn = jest.fn();
    const progress = new WorkerDrainProgress(
      { log: jest.fn(), warn },
      'test',
      jest.fn(async () => {
        throw new Error('count failed');
      }),
    );

    await expect(
      progress.run({
        batchPosition: 1,
        batchTotal: 1,
        details: 'jobId=job-2',
        task,
      }),
    ).resolves.toBeUndefined();

    expect(task).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('count failed'));
  });
});
