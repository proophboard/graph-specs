let queue: Promise<unknown> = Promise.resolve();

/**
 * Runs `fn` after all previously submitted exclusive operations have finished. Used for commands that touch
 * several files, so two of them in the same process never interleave.
 */
export function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn);
  queue = run.catch(() => undefined);
  return run;
}
