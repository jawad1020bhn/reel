/* How much glass this device can afford.

   Blur is the expensive part of the material: `backdrop-filter` and the kit's
   shaders cost real milliseconds on a mid-range Android phone, and the film
   grain and the wide gradients cost more. A device that says it is small, or
   that asked to save data, gets the flat version of the same palette — solid
   tints instead of frost — and everything else stays the same.

   Written to <html data-perf> before the first paint, so nothing has to
   re-render to become cheap. */

export type PerfMode = 'low' | 'high'

interface NetworkInformation {
  saveData?: boolean
  effectiveType?: string
}

export function detectPerf(): PerfMode {
  if (typeof navigator === 'undefined') return 'high'
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: NetworkInformation }
  const cores = nav.hardwareConcurrency || 8
  const memory = nav.deviceMemory ?? 8
  const connection = nav.connection
  const saveData = !!connection?.saveData
  const slow = /^(slow-2g|2g|3g)$/.test(connection?.effectiveType || '')
  return saveData || slow || memory <= 4 || cores <= 4 ? 'low' : 'high'
}

export function applyPerfMode(): PerfMode {
  const mode = detectPerf()
  try {
    document.documentElement.dataset.perf = mode
  } catch {
    /* an element-less document: nothing to do */
  }
  return mode
}
