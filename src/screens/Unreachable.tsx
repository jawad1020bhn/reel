import { ArrowUpRight, RotateCcw, Sparkles } from 'lucide-react'
import { useMemo, useState } from 'react'

import { GlassActionButton } from '@/components/liquid-glass'
import { Switch } from '@/components/liquid-glass/controls/Switch'
import { notify } from '@/lib/notify'
import { EmptyState, SectionHead } from '@/components/ui'
import type { Post } from '@/data/types'
import { posterOf, relative, titleOf, smallImage } from '@/lib/format'
import { useRouter, screenPath } from '@/router'
import { useStore } from '@/store'

import { Screen, usePostOpen } from './shared'

/** Posts whose media failed to load here. A filter, never a deletion: stars,
    reels and progress survive and the post can always be opened again. */
export function UnreachableScreen() {
  const { posts, state, dispatch } = useStore()
  const { navigate } = useRouter()
  const open = usePostOpen()
  const [checking, setChecking] = useState(false)

  const flagged = useMemo(() => posts.filter((post) => state.unreachable[post.id]), [posts, state.unreachable])

  const probe = async (post: Post): Promise<boolean> => {
    const source = posterOf(post)
    if (!source) return false
    return new Promise((resolve) => {
      const image = new Image()
      image.onload = () => resolve(true)
      image.onerror = () => resolve(false)
      image.src = source
    })
  }

  const recheck = async (): Promise<void> => {
    setChecking(true)
    let alive = 0
    for (const post of flagged) {
      if (await probe(post)) {
        alive += 1
        dispatch({ type: 'unreachable', id: post.id, value: false })
      }
    }
    setChecking(false)
    notify.success(alive ? `${alive} back in reach` : 'Still unreachable', {
      description: alive ? 'They return to the feeds at once.' : 'Their CDN copies are gone.',
    })
  }

  return (
    <Screen>
      <SectionHead
        eyebrow="Unreachable"
        title="Missing media"
        count={`${flagged.length} flagged`}
        actions={
          flagged.length > 0 ? (
            <GlassActionButton
              pendingLabel="Checking"
              successLabel="Checked"
              onAction={recheck}
              className="text-ink"
            >
              <RotateCcw size={14} className="mr-1.5 inline" /> Re-check
            </GlassActionButton>
          ) : undefined
        }
      >
        A post lands here when its artwork or clip fails to load. It is a filter, not a deletion: stars, reels and
        progress stay, and the post opens again the moment it answers.
      </SectionHead>

      <div className="glass mb-5 flex flex-col gap-3 rounded-2xl p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[13px] text-ink">Leave unreachable posts out of the feeds</p>
          <p className="mt-0.5 text-[12px] text-ink-muted">
            {state.prefs.hideUnreachable ? 'On — the cinema skips them.' : 'Off — they still appear while flagged.'}
          </p>
        </div>
        <Switch
          label=""
          checked={state.prefs.hideUnreachable}
          onChange={(checked) => dispatch({ type: 'prefs', patch: { hideUnreachable: checked } })}
          color="#e50914"
        />
      </div>

      {checking && <p className="mb-3 font-mono text-[10px] tracking-[0.14em] text-ink-faint uppercase">Probing the CDN…</p>}

      {flagged.length === 0 ? (
        <EmptyState
          icon={Sparkles}
          title="Everything answers"
          action={
            <button
              type="button"
              onClick={() => navigate(screenPath.library())}
              className="rounded-full border border-white/12 bg-white/[0.05] px-4 py-2 text-[12.5px] text-ink"
            >
              Back to the library
            </button>
          }
        >
          Nothing in the library is flagged. If a poster or clip fails later, it will appear here on its own.
        </EmptyState>
      ) : (
        <ul className="glass divide-y divide-white/6 overflow-hidden rounded-2xl">
          {flagged.map((post) => (
            <li key={post.id} className="flex items-center gap-3 p-2.5 pr-3">
              <button
                type="button"
                onClick={() => open(post)}
                className="h-16 w-24 shrink-0 overflow-hidden rounded-lg bg-black/60"
                aria-label={`Open ${titleOf(post)}`}
              >
                <img src={smallImage(posterOf(post)) || undefined} alt="" loading="lazy" decoding="async" className="size-full object-cover opacity-45" />
              </button>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] text-ink">{titleOf(post)}</p>
                <p className="truncate font-mono text-[10.5px] text-ink-muted">
                  @{post.author.username} · saved {relative(post.savedAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  dispatch({ type: 'unreachable', id: post.id, value: false })
                  notify.success('Back in the feeds')
                }}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.05] px-3 text-[11.5px] text-ink-muted transition-colors hover:text-ink"
              >
                <RotateCcw size={12} /> Restore
              </button>
              <button
                type="button"
                onClick={() => navigate(screenPath.viewer(post.id))}
                aria-label="Open the post"
                className="grid size-9 shrink-0 place-items-center rounded-full border border-white/10 bg-white/[0.04] text-ink-muted transition-colors hover:text-ink"
              >
                <ArrowUpRight size={13} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Screen>
  )
}
