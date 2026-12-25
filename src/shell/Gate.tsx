import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'

import { GlassCard } from '@/components/liquid-glass'

const READY = (): XreelsSiteConfig =>
  (typeof window !== 'undefined' && window.XREELS_SITE) || {}

/** The gate stands before any store exists, so it carries its own light. */
function GateBackdrop() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 bg-cinema grain">
      <div
        className="absolute inset-0"
        style={{
          background: [
            'radial-gradient(52% 40% at 18% 96%, rgba(229,9,20,0.32), transparent 70%)',
            'radial-gradient(44% 36% at 86% 8%, rgba(84,185,197,0.2), transparent 72%)',
            'radial-gradient(36% 30% at 72% 68%, rgba(120,72,210,0.16), transparent 72%)',
          ].join(','),
        }}
      />
    </div>
  )
}

async function digest(salt: string, value: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${salt}:${value}`)
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * The deployment passcode, unchanged in spirit: only a salted SHA-256 digest
 * travels with the site, nothing about the unlock is stored, and only the
 * browser ever checks it. A local dev session skips it unless `?gate=1` is
 * asked for (the screen is part of the product; it should be visible on
 * purpose, not on every reload while the UI is being built).
 *
 * The opening-hours calendar of the previous build is not ported; the gate is
 * open whenever the digest matches.
 */
export function Gate({ children }: { children: ReactNode }) {
  const config = READY()
  const wantsPreview = new URLSearchParams(window.location.search).get('gate') === '1'
  const required = !!config.hash && (wantsPreview || !import.meta.env.DEV)
  const [unlocked, setUnlocked] = useState(!required)
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (required) input.current?.focus()
  }, [required])

  if (config.closed) {
    return (
      <main className="relative grid min-h-dvh place-items-center px-4">
        <GateBackdrop />
        <GlassCard className="w-full max-w-sm p-8 text-center">
          <p className="label">saves</p>
          <p className="display mt-2 text-4xl text-ink">Closed</p>
          <p className="mt-3 text-[13px] leading-relaxed text-ink-muted">
            {config.closedNotice || 'This library has been closed by its owner.'}
          </p>
        </GlassCard>
      </main>
    )
  }

  if (unlocked) return <>{children}</>

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    if (busy) return
    const typed = value.trim()
    if (!typed) {
      setError('Enter the passcode to continue.')
      input.current?.focus()
      return
    }
    setBusy(true)
    setError('')
    try {
      const hashed = await digest(config.salt || '', typed)
      if (hashed === config.hash) {
        setUnlocked(true)
        return
      }
      setError('That passcode is not right.')
      setValue('')
      input.current?.focus()
    } catch {
      setError('This browser cannot check the passcode.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="relative grid min-h-dvh place-items-center px-4">
      <GateBackdrop />
      <form onSubmit={submit} className="w-full max-w-sm">
        <GlassCard className="w-full p-7">
          <div className="flex items-center gap-2.5">
            <span className="grid size-9 place-items-center rounded-xl bg-accent/15">
              <svg viewBox="0 0 64 64" width="18" height="18" aria-hidden>
                <path d="M20 12 H44 V48 L32 38.5 L20 48 Z" fill="#e50914" />
              </svg>
            </span>
            <p className="font-display text-2xl tracking-wide text-ink">{config.title || 'saves'}</p>
          </div>
          <p className="mt-5 text-[14px] leading-relaxed text-ink">
            {error ? error : 'Your library is one passcode away.'}
          </p>
          {!error && (
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-muted">
              Entered once per visit. Nothing about the unlock is stored.
            </p>
          )}
          <label htmlFor="site-passcode" className="label mt-6 block">
            Passcode
          </label>
          <input
            id="site-passcode"
            ref={input}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            inputMode="numeric"
            autoComplete="one-time-code"
            spellCheck={false}
            className="mt-2 h-12 w-full rounded-xl border border-white/12 bg-black/40 px-3.5 font-mono text-[15px] tracking-[0.3em] text-ink outline-none focus-visible:border-accent/60"
            aria-invalid={!!error}
          />
          <button
            type="submit"
            disabled={busy}
            className="mt-4 h-11 w-full rounded-full bg-accent text-[13.5px] font-semibold text-white transition-colors hover:bg-[#ff1a25] disabled:opacity-60"
          >
            {busy ? 'Checking…' : 'Enter library'}
          </button>
          {config.hint && <p className="mt-3 text-center text-[11.5px] text-ink-faint">Hint: {config.hint}</p>}
          <p className="mt-4 text-center font-mono text-[10px] tracking-[0.14em] text-ink-faint uppercase">
            Private cinema · local-first
          </p>
        </GlassCard>
      </form>
    </main>
  )
}
