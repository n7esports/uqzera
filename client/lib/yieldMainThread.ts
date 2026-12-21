export function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => {
    const scheduler = (
      globalThis as unknown as {
        scheduler?: { yield?: () => Promise<void> };
      }
    ).scheduler;

    if (scheduler && typeof scheduler.yield === 'function') {
      void scheduler.yield().then(resolve);
      return;
    }

    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        setTimeout(resolve, 0);
      });
      return;
    }

    setTimeout(resolve, 0);
  });
}

export async function processInChunks<T>(
  items: readonly T[],
  chunkSize: number,
  worker: (_item: T, _index: number) => void | Promise<void>
): Promise<void> {
  const safeChunkSize = Math.max(1, chunkSize);
  for (let i = 0; i < items.length; i += safeChunkSize) {
    const end = Math.min(i + safeChunkSize, items.length);
    for (let j = i; j < end; j += 1) {
      await worker(items[j], j);
    }
    if (end < items.length) {
      await yieldToMainThread();
    }
  }
}

export function measureAndMutate<TRead, TWrite>(
  readFn: () => TRead,
  writeFn: (_measured: TRead) => TWrite
): TWrite {
  const measured = readFn();
  return writeFn(measured);
}
