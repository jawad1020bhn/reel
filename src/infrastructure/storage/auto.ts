/* infra.storage.auto — the best StoragePort available: IndexedDB → localStorage →
   memory. Calls before the probe finishes are queued, so app code can use it from
   the first tick. Large values go to IndexedDB only. */
XR.define("infra.storage.auto", ["infra.storage.idb", "infra.storage.local", "infra.storage.memory"], function (idb: IdbStoragePort, local: LocalStoragePort, memory: MemoryStoragePort) {
  "use strict";
  let primary: TierPort | null = null;
  const ready = (async () => {
    try { await Promise.race([idb.probe(), new Promise((_, rej) => setTimeout(() => rej(new Error("idb timeout")), 2500))]); primary = idb; }
    catch (err) { console.warn("[storage] IndexedDB unavailable → " + (local.available() ? "localStorage" : "memory"), (err as Error)?.message || err); primary = local.available() ? local : memory; }
    return primary;
  })();
  const call = (m: keyof TierPort, ...args: unknown[]): Promise<any> => ready.then((p) => (p[m] as (...a: unknown[]) => unknown)(...args));
  return {
    get kind(): string { return primary ? primary.kind : "pending"; },
    ready,
    get: (k: string) => call("get", k),
    set: (k: string, v: unknown) => call("set", k, v),
    remove: (k: string) => call("remove", k),
    keys: () => call("keys"),
    clear: () => call("clear"),
    estimate: () => call("estimate"),
  };
});
