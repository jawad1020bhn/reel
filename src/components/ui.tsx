import { useMemo, type ComponentType, type ReactNode } from 'react'
import { Compass, Folder, Grid2x2, History, Play, Settings, Sparkles, Upload, Users, ChartNoAxesColumn } from 'lucide-react'

import { useRouter, screenPath } from '@/router'
import { useStore } from '@/store'

export type IconType = ComponentType<{ size?: number | string; strokeWidth?: number; className?: string }>

/* ── small chrome pieces ─────────────────────────────────────────────────────
   These are plain CSS glass: chrome you press a hundred times a session, with no
   second canvas. The kit's glass is saved for the interactions that earn it. */

export function Chip({
  children,
  active = false,
  onClick,
  title,
}: {
  children: ReactNode
  active?: boolean
  onClick?: () => void
  title?: string
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-[12.5px] font-medium transition-colors duration-200 ${
        active
          ? 'border-accent/60 bg-accent/15 text-ink'
          : 'border-white/10 bg-white/[0.045] text-ink-muted hover:border-white/20 hover:text-ink'
      }`}
    >
      {children}
    </button>
  )
}

export function IconButton({
  label,
  onClick,
  children,
  variant = 'default',
  className = '',
}: {
  label: string
  onClick?: () => void
  children: ReactNode
  variant?: 'default' | 'accent' | 'plain'
  className?: string
}) {
  const tone =
    variant === 'accent'
      ? 'bg-accent text-white border-accent/40 hover:bg-[#ff1a25]'
      : variant === 'plain'
        ? 'border-transparent bg-transparent text-ink-muted hover:text-ink'
        : 'border-white/10 bg-white/[0.05] text-ink hover:border-white/20 hover:bg-white/[0.09]'
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`inline-flex size-10 items-center justify-center rounded-full border backdrop-blur-xl transition-colors duration-200 ${tone} ${className}`}
    >
      {children}
    </button>
  )
}

export function SectionHead({
  eyebrow,
  title,
  count,
  actions,
  children,
}: {
  eyebrow: string
  title: string
  count?: ReactNode
  actions?: ReactNode
  children?: ReactNode
}) {
  return (
    <header className="flex flex-col gap-4 pb-6 pt-2 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <p className="label">{eyebrow}</p>
        <div className="mt-1.5 flex items-baseline gap-3">
          <h1 className="display text-[clamp(2.2rem,5vw,3.4rem)] text-ink">{title}</h1>
          {count !== undefined && count !== null && (
            <span className="font-mono text-[11px] tracking-[0.14em] text-ink-faint uppercase">{count}</span>
          )}
        </div>
        {children && <div className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-ink-muted">{children}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="glass rounded-2xl p-4">
      <p className="label">{label}</p>
      <p className="mt-2 font-display text-3xl leading-none tracking-wide text-ink">{value}</p>
      {hint && <p className="mt-1.5 text-[11.5px] text-ink-faint">{hint}</p>}
    </div>
  )
}

export function Meter({ value, max, tone = 'accent' }: { value: number; max: number; tone?: 'accent' | 'teal' | 'ink' }) {
  const width = max > 0 ? Math.min(100, Math.max(2, (value / max) * 100)) : 0
  const colour = tone === 'accent' ? 'bg-accent' : tone === 'teal' ? 'bg-teal' : 'bg-white/60'
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/8">
      <div className={`h-full rounded-full ${colour}`} style={{ width: `${width}%` }} />
    </div>
  )
}

export function EmptyState({
  icon: Icon,
  title,
  children,
  action,
}: {
  icon: IconType
  title: string
  children?: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="glass flex flex-col items-center gap-3 rounded-3xl px-6 py-14 text-center">
      <span className="grid size-12 place-items-center rounded-full border border-white/10 bg-white/[0.04] text-ink-muted">
        <Icon size={20} />
      </span>
      <p className="display text-2xl text-ink">{title}</p>
      {children && <p className="max-w-md text-[13px] leading-relaxed text-ink-muted">{children}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}

export function SourceTag({ source }: { source: 'x' | 'reddit' | 'file' }) {
  const label = source === 'x' ? 'X' : source === 'reddit' ? 'Reddit' : 'File'
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-white/12 bg-black/40 px-2 py-0.5 font-mono text-[9.5px] tracking-[0.14em] text-ink-muted uppercase backdrop-blur">
      {label}
    </span>
  )
}

/* ── the destinations, in one place (header, tab bar, palette, settings) ──── */

export interface Destination {
  value: string
  label: string
  path: string
  icon: IconType
  hint: string
  group: 'dock' | 'more'
}

export const DESTINATIONS: Destination[] = [
  { value: 'watch', label: 'Watch', path: screenPath.watch(), icon: Play, hint: 'The cinema feed', group: 'dock' },
  { value: 'discover', label: 'Discover', path: screenPath.discover(), icon: Compass, hint: 'Rails and picks', group: 'dock' },
  { value: 'library', label: 'Library', path: screenPath.library(), icon: Grid2x2, hint: 'Everything you saved', group: 'dock' },
  { value: 'collections', label: 'Collections', path: screenPath.collections(), icon: Folder, hint: 'Your own reels', group: 'dock' },
  { value: 'insights', label: 'Insights', path: screenPath.insights(), icon: ChartNoAxesColumn, hint: 'What the library holds', group: 'more' },
  { value: 'creators', label: 'Creators', path: screenPath.creators(), icon: Users, hint: 'Who you keep', group: 'more' },
  { value: 'history', label: 'History', path: screenPath.history(), icon: History, hint: 'Recently watched', group: 'more' },
  { value: 'import', label: 'Import', path: screenPath.import(), icon: Upload, hint: 'Add an export', group: 'more' },
  { value: 'unreachable', label: 'Unreachable', path: screenPath.unreachable(), icon: Sparkles, hint: 'Missing media', group: 'more' },
  { value: 'settings', label: 'Settings', path: screenPath.settings(), icon: Settings, hint: 'How it behaves', group: 'more' },
]

export function useDestination() {
  const { route } = useRouter()
  const { navigate } = useRouter()
  return useMemo(
    () => ({
      current: route.screen,
      go: (destination: Destination) => navigate(destination.path),
    }),
    [navigate, route.screen],
  )
}
