/* Toasts, without a WebGL surface.

   The kit's toaster is lovely and costs the glass engine: a whole shader
   context to say "Starred". Toasts are transient chrome, so they wear the CSS
   material like the dock — and because they live behind a tiny store, a screen
   that only needs to *report* something does not pull the kit into its chunk. */

export type ToastKind = 'success' | 'error' | 'info'

export interface ToastAction {
  label: string
  onClick: () => void
}

export interface ToastOptions {
  description?: string
  action?: ToastAction
  /** Milliseconds on screen. Defaults to 4200, or 7000 when it carries an action. */
  duration?: number
}

export interface ToastItem extends ToastOptions {
  id: number
  kind: ToastKind
  title: string
}

const LIMIT = 3
let items: ToastItem[] = []
let counter = 0
const listeners = new Set<() => void>()

function emit(): void {
  for (const listener of listeners) listener()
}

export function subscribeToasts(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getToasts(): ToastItem[] {
  return items
}

export function dismissToast(id: number): void {
  const next = items.filter((item) => item.id !== id)
  if (next.length === items.length) return
  items = next
  emit()
}

function push(kind: ToastKind, title: string, options: ToastOptions = {}): number {
  const id = ++counter
  items = [...items, { id, kind, title, ...options }].slice(-LIMIT)
  emit()
  setTimeout(() => dismissToast(id), options.duration ?? (options.action ? 7000 : 4200))
  return id
}

export const notify = {
  success: (title: string, options?: ToastOptions): number => push('success', title, options),
  error: (title: string, options?: ToastOptions): number => push('error', title, options),
  info: (title: string, options?: ToastOptions): number => push('info', title, options),
  dismiss: dismissToast,
}
