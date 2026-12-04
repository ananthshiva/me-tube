const chains = new Map<string, Promise<unknown>>();

/** Runs tasks that share a key one after another (in call order); different keys run in parallel. A failed task doesn't block the next. */
export function serialized<T>(key: string, task: () => Promise<T>): Promise<T> {
  const run = (chains.get(key) ?? Promise.resolve()).catch(() => {}).then(task);
  chains.set(key, run);
  run
    .catch(() => {})
    .finally(() => {
      if (chains.get(key) === run) chains.delete(key);
    });
  return run;
}
