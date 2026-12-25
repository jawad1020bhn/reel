import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useRef, type ReactNode } from 'react'

export function Rail({
  title,
  hint,
  action,
  children,
}: {
  title: string
  hint?: string
  action?: ReactNode
  children: ReactNode
}) {
  const track = useRef<HTMLDivElement | null>(null)

  const slide = (direction: 1 | -1): void => {
    const element = track.current
    if (!element) return
    element.scrollBy({ left: direction * Math.max(280, element.clientWidth * 0.72), behavior: 'smooth' })
  }

  return (
    <section className="relative">
      <div className="mb-3 flex items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-[1.55rem] leading-none tracking-wide text-ink uppercase">{title}</h2>
          {hint && <p className="mt-1 text-[12px] text-ink-faint">{hint}</p>}
        </div>
        <div className="flex items-center gap-1.5">
          {action}
          <div className="hidden items-center gap-1.5 sm:flex">
            <button
              type="button"
              aria-label={`Scroll ${title} left`}
              onClick={() => slide(-1)}
              className="grid size-8 place-items-center rounded-full border border-white/10 bg-white/[0.04] text-ink-muted transition-colors hover:text-ink"
            >
              <ChevronLeft size={15} />
            </button>
            <button
              type="button"
              aria-label={`Scroll ${title} right`}
              onClick={() => slide(1)}
              className="grid size-8 place-items-center rounded-full border border-white/10 bg-white/[0.04] text-ink-muted transition-colors hover:text-ink"
            >
              <ChevronRight size={15} />
            </button>
          </div>
        </div>
      </div>
      <div
        ref={track}
        className="no-scrollbar -mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-2"
        style={{ scrollbarWidth: 'none' }}
      >
        {children}
      </div>
    </section>
  )
}

export function RailItem({ children, width = 232 }: { children: ReactNode; width?: number }) {
  return (
    <div className="shrink-0 snap-start" style={{ width }}>
      {children}
    </div>
  )
}
