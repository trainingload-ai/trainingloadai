import type {
  FitWorkerRequestPayload,
  FitWorkerResponse,
} from "./fit-view-model";

// Each worker owns one decoded file. A failed replacement cannot change the
// pages or exports served by the worker backing the visible results.
export function createViewerWorker() {
  const worker = new Worker(new URL("./fit-view-worker.ts", import.meta.url), {
    type: "module",
    name: "fit-file-viewer",
  });
  const pending = new Map<
    number,
    {
      resolve: (response: FitWorkerResponse) => void;
      reject: (error: Error) => void;
    }
  >();
  let id = 0;
  let stopped = false;
  const stop = () => {
    stopped = true;
    worker.terminate();
    for (const job of pending.values())
      job.reject(new Error("WORKER_TERMINATED"));
    pending.clear();
  };
  worker.onmessage = ({ data }: MessageEvent<FitWorkerResponse>) => {
    const job = pending.get(data.id);
    if (!job) return;
    pending.delete(data.id);
    if (data.type === "error") job.reject(new Error(data.message));
    else job.resolve(data);
  };
  worker.onerror = stop;
  worker.onmessageerror = stop;
  function request<T extends FitWorkerResponse>(
    message: FitWorkerRequestPayload,
    transfer: Transferable[] = [],
  ) {
    const key = ++id;
    return new Promise<T>((resolve, reject) => {
      if (stopped) throw new Error("WORKER_TERMINATED");
      pending.set(key, { resolve: (value) => resolve(value as T), reject });
      try {
        worker.postMessage({ ...message, id: key }, transfer);
      } catch (error) {
        pending.delete(key);
        reject(error);
      }
    });
  }
  return { stop, request };
}
