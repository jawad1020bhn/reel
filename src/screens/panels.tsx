import { useState } from 'react'

/* The two panels the app needs before any screen exists: reading, and failing to
   read. No kit here on purpose — the first paint of a phone should not wait for
   the glass engine, and neither of these has an interaction worth a canvas. */

export function LibraryUnreadable({ errors, onRetry }: { errors: string[]; onRetry: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const retry = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    try {
      await onRetry()
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="grid min-h-[60vh] place-items-center px-4">
      <div className="glass w-full max-w-lg rounded-2xl p-6">
        <p className="label">Library unreachable</p>
        <p className="display mt-2 text-3xl text-ink">The export could not be read</p>
        <p className="mt-2 text-[13px] leading-relaxed text-ink-muted">
          The app is running, but the files beside it did not arrive. They are served from{' '}
          <code className="font-mono text-[12px] text-ink">/data/</code>, so a deployment has to ship that folder
          next to <code className="font-mono text-[12px] text-ink">index.html</code>.
        </p>
        <ul className="mt-4 space-y-1 font-mono text-[11px] break-words text-warn">
          {errors.slice(0, 4).map((error) => (
            <li key={error}>{error}</li>
          ))}
        </ul>
        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={() => void retry()}
            disabled={busy}
            className="h-10 rounded-full bg-accent px-4 text-[12.5px] font-semibold text-white transition-colors hover:bg-[#ff1a25] disabled:opacity-60"
          >
            {busy ? 'Reading again…' : 'Try again'}
          </button>
          <a
            href="#/import"
            className="inline-flex h-10 items-center rounded-full border border-white/12 bg-white/[0.05] px-4 text-[12.5px] text-ink"
          >
            Add an export
          </a>
        </div>
      </div>
    </div>
  )
}

export function LibraryLoading({ label, done, total }: { label: string; done: number; total: number }) {
  const percent = total ? Math.min(100, Math.round((done / total) * 100)) : 0
  return (
    <div className="grid min-h-[60vh] place-items-center px-4">
      <div className="glass w-full max-w-sm rounded-2xl p-6">
        <p className="label">Reading the library</p>
        <p className="mt-2 truncate font-mono text-[12px] text-ink-muted">{label}</p>
        <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/10">
          <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${percent}%` }} />
        </div>
        <p className="mt-2 text-right font-mono text-[10px] tracking-[0.1em] text-ink-faint">{percent}%</p>
      </div>
    </div>
  )
}
