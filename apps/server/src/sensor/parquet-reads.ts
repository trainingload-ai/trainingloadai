import { forEachWithConcurrency } from '@/utils/async-concurrency.util';

/**
 * Keep manifest order and drain in-flight I/O on failure. A caller can then
 * release its temporary directory without racing a worker that is still writing.
 */
export async function mapParquetReads<T, R>(
  files: readonly T[],
  concurrency: number,
  read: (file: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(files.length);
  let failure: { error: unknown } | undefined;
  await forEachWithConcurrency(files, concurrency, async (file, index) => {
    if (failure) return;
    try {
      results[index] = await read(file, index);
    } catch (error) {
      failure ??= { error };
    }
  });
  if (failure) throw failure.error;
  return results;
}
