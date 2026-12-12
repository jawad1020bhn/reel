/* infra.storage.memory — StoragePort that forgets on reload (tests, private mode fallbacks). */
XR.define("infra.storage.memory", [], function () {
  "use strict";
  const map = new Map<string, unknown>();
  return {
    kind: "memory",
    async get(key: string): Promise<unknown> { return map.has(key) ? map.get(key) : null; },
    async set(key: string, value: unknown): Promise<boolean> { map.set(key, value); return true; },
    async remove(key: string): Promise<boolean> { map.delete(key); return true; },
    async keys(): Promise<string[]> { return [...map.keys()]; },
    async clear(): Promise<boolean> { map.clear(); return true; },
    async estimate(): Promise<null> { return null; },
  };
});
