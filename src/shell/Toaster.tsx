import { AlertTriangle, Check, Info, X } from 'lucide-react'
import { useSyncExternalStore } from 'react'

import { notify, subscribeToasts, getToasts, type ToastItem } from '@/lib/notify'

/* The stack at the top right. CSS glass, no canvas: a toast is a sentence, not a
   surface, and the engine is worth more for the dialogs than for "Starred". */

const ICON = {
  success: Check,
  error: AlertTriangle,
  info: Info,
} as const

const TONE = {
  success: 'text-ink',
  error: 'text-warn',
  info: 'text-teal',
} as const

function Toast({ item }: { item: ToastItem }) {
  const Icon = ICON[item.kind]
  return (
    <li
      role="status"
      className="fade-in pointer-events-auto flex w-[min(92vw,380px)] items-start gap-3 rounded-2xl border border-white/10 bg-cinema-2/95 p-3.5 shadow-[0_24px_60px_-28px_rgba(0,0,0,0.95)] backdrop-blur-xl supports-[backdrop-filter]:bg-cinema-2/85"
    >
      <span className={`mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-white/[0.06] ${TONE[item.kind]}`}>
        <Icon size={13} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] leading-snug font-medium text-ink">{item.title}</p>
        {item.description && <p className="mt-0.5 text-[11.5px] leading-snug text-ink-muted">{item.description}</p>}
        {item.action && (
          <button
            type="button"
            onClick={() => {
              item.action?.onClick()
              notify.dismiss(item.id)
            }}
            className="mt-2 h-8 rounded-full border border-white/12 bg-white/[0.06] px-3 text-[11.5px] font-medium text-ink transition-colors hover:bg-white/[0.12]"
          >
            {item.action.label}
          </button>
        )}
      </div>
      <button
        type="button"
        onClick={() => notify.dismiss(item.id)}
        aria-label="Dismiss"
        className="grid size-7 shrink-0 place-items-center rounded-full text-ink-faint transition-colors hover:text-ink"
      >
        <X size={13} />
      </button>
    </li>
  )
}

export function Toaster() {
  const items = useSyncExternalStore(subscribeToasts, getToasts, getToasts)
  if (!items.length) return null
  return (
    <div
      className="pointer-events-none fixed inset-x-0 z-50 flex justify-center px-3 sm:justify-end sm:px-4"
      /* Below the floating header rather than over it, and clear of the notch. */
      style={{ top: 'calc(env(safe-area-inset-top, 0px) + 72px)' }}
    >
      <ul className="flex flex-col items-end gap-2">
        {items.map((item) => (
          <Toast key={item.id} item={item} />
        ))}
      </ul>
    </div>
  )
}
