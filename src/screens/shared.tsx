import { Check, FolderPlus, Plus } from 'lucide-react'
import { useState, type ReactNode } from 'react'

import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from '@/components/liquid-glass/glass-dialog'
import { toast } from '@/components/liquid-glass/glass-toast'
import type { Post } from '@/data/types'
import { titleOf } from '@/lib/format'
import { useRouter, screenPath } from '@/router'
import { useStore } from '@/store'

export function Screen({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className={`page-enter mx-auto w-full ${wide ? 'max-w-[1600px]' : 'max-w-[1400px]'} px-4 pb-40 md:px-8`}>
      {children}
    </div>
  )
}

export function usePostOpen() {
  const { navigate } = useRouter()
  return (post: Post) => navigate(screenPath.viewer(post.id))
}

/** The one place a post may be put into a reel. */
export function CollectDialog({ post, onClose }: { post: Post | null; onClose: () => void }) {
  const { state, dispatch } = useStore()
  const [name, setName] = useState('')

  const create = (): void => {
    const trimmed = name.trim()
    if (!trimmed) return
    dispatch({ type: 'collection:create', name: trimmed })
    setName('')
    toast.success(`“${trimmed}” created`)
  }

  return (
    <GlassDialog open={!!post} onOpenChange={(open) => !open && onClose()}>
      <GlassDialogContent>
        <GlassDialogTitle>Add to a reel</GlassDialogTitle>
        <GlassDialogDescription>{post ? titleOf(post) : 'Pick a collection for this post.'}</GlassDialogDescription>

        <div className="mt-4 flex max-h-56 flex-col gap-1 overflow-y-auto">
          {state.collections.length === 0 && (
            <p className="px-1 py-3 text-[12.5px] text-ink-muted">No reels yet — name one below.</p>
          )}
          {state.collections.map((collection) => {
            const inside = !!post && collection.postIds.includes(post.id)
            return (
              <button
                key={collection.id}
                type="button"
                onClick={() => {
                  if (!post) return
                  if (inside) dispatch({ type: 'collection:remove', id: collection.id, postId: post.id })
                  else dispatch({ type: 'collection:add', id: collection.id, postIds: [post.id] })
                  toast.success(inside ? `Removed from ${collection.name}` : `Added to ${collection.name}`)
                }}
                className="flex items-center justify-between gap-3 rounded-xl px-2.5 py-2.5 text-left text-[13px] text-ink transition-colors hover:bg-white/8"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <span className="grid size-7 shrink-0 place-items-center rounded-lg border border-white/10 bg-white/[0.04]">
                    <FolderPlus size={13} className="text-ink-muted" />
                  </span>
                  <span className="truncate">{collection.name}</span>
                  <span className="font-mono text-[10px] text-ink-faint">{collection.postIds.length}</span>
                </span>
                {inside && <Check size={14} className="text-accent-text" />}
              </button>
            )
          })}
        </div>

        <div className="mt-4 flex items-center gap-2 rounded-xl border border-white/10 bg-black/30 p-1.5 pl-3">
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                create()
              }
            }}
            placeholder="New reel…"
            aria-label="New reel name"
            className="h-9 w-full bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-faint"
          />
          <button
            type="button"
            onClick={create}
            aria-label="Create the reel"
            className="grid size-8 shrink-0 place-items-center rounded-lg bg-white/10 text-ink transition-colors hover:bg-white/16"
          >
            <Plus size={15} />
          </button>
        </div>

        <GlassDialogFooter>
          <GlassDialogClose>Done</GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  )
}

export function NewCollectionDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean
  onClose: () => void
  onCreated?: (name: string) => void
}) {
  const { dispatch } = useStore()
  const [name, setName] = useState('')

  const create = (): void => {
    const trimmed = name.trim()
    if (!trimmed) return
    dispatch({ type: 'collection:create', name: trimmed })
    toast.success(`“${trimmed}” created`)
    onCreated?.(trimmed)
    setName('')
    onClose()
  }

  return (
    <GlassDialog open={open} onOpenChange={(next) => !next && onClose()}>
      <GlassDialogContent>
        <GlassDialogTitle>New reel</GlassDialogTitle>
        <GlassDialogDescription>Group posts into a sequence you can play on its own.</GlassDialogDescription>
        <input
          autoFocus
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              create()
            }
          }}
          placeholder="Late night, Film references, Summer…"
          aria-label="Reel name"
          className="mt-5 h-11 w-full rounded-xl border border-white/12 bg-black/35 px-3.5 text-[13.5px] text-ink outline-none placeholder:text-ink-faint focus-visible:border-accent/60"
        />
        <GlassDialogFooter>
          <GlassDialogClose>Cancel</GlassDialogClose>
          <GlassDialogClose variant="solid" onClick={create}>
            Create reel
          </GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  )
}

/** Nothing was read: say which file failed and offer the retry, instead of an
    empty cinema that looks like an empty library. */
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
