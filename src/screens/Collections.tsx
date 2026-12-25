import { ArrowLeft, Folder, Pencil, Play, Plus, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'

import { GlassSlideToConfirm } from '@/components/liquid-glass'
import { notify } from '@/lib/notify'
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogTitle } from '@/components/liquid-glass/glass-dialog'
import { PostTile } from '@/components/PostTile'
import { EmptyState, SectionHead } from '@/components/ui'
import type { Post } from '@/data/types'
import { compact, posterOf, smallImage, titleOf } from '@/lib/format'
import { useRouter, screenPath } from '@/router'
import { useStore } from '@/store'

import { CollectDialog, NewCollectionDialog, Screen, usePostOpen } from './shared'

export function CollectionsScreen() {
  const { state, dispatch, byId } = useStore()
  const { route, navigate } = useRouter()
  const open = usePostOpen()
  const [creating, setCreating] = useState(false)
  const [collect, setCollect] = useState<Post | null>(null)
  const [renaming, setRenaming] = useState(false)
  const [name, setName] = useState('')

  const collection = route.param ? state.collections.find((entry) => entry.id === route.param) : undefined
  const posts = useMemo(
    () => (collection ? collection.postIds.map((id) => byId.get(id)).filter((post): post is Post => !!post) : []),
    [byId, collection],
  )

  if (collection) {
    return (
      <Screen wide>
        <div className="mb-4 flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate(screenPath.collections())}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[12px] text-ink-muted transition-colors hover:text-ink"
          >
            <ArrowLeft size={13} /> All reels
          </button>
        </div>

        <SectionHead
          eyebrow="Reel"
          title={collection.name}
          count={`${posts.length} posts`}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {posts.length > 0 && (
                <button
                  type="button"
                  onClick={() => open(posts[0])}
                  className="inline-flex h-10 items-center gap-2 rounded-full bg-white px-4 text-[12.5px] font-semibold text-black transition-colors hover:bg-white/85"
                >
                  <Play size={14} fill="currentColor" /> Play the reel
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setName(collection.name)
                  setRenaming(true)
                }}
                className="inline-flex h-10 items-center gap-2 rounded-full border border-white/10 bg-white/[0.05] px-4 text-[12.5px] text-ink"
              >
                <Pencil size={13} /> Rename
              </button>
            </div>
          }
        >
          A sequence you made by hand. Play it from the first post, or take posts out as you go.
        </SectionHead>

        {posts.length === 0 ? (
          <EmptyState
            icon={Folder}
            title="This reel is empty"
            action={
              <button
                type="button"
                onClick={() => navigate(screenPath.library())}
                className="rounded-full border border-white/12 bg-white/[0.05] px-4 py-2 text-[12.5px] text-ink"
              >
                Browse the library
              </button>
            }
          >
            Open any post, choose “Add to a reel”, and it lands here.
          </EmptyState>
        ) : (
          <div className="columns-2 gap-3 sm:columns-3 xl:columns-4">
            {posts.map((post) => (
              <div key={post.id} className="mb-3 break-inside-avoid">
                <div className="relative">
                  <PostTile post={post} onOpen={open} onCollect={setCollect} />
                  <button
                    type="button"
                    aria-label={`Remove ${titleOf(post)} from ${collection.name}`}
                    onClick={() => {
                      dispatch({ type: 'collection:remove', id: collection.id, postId: post.id })
                      notify.success('Removed from the reel')
                    }}
                    className="absolute right-2 bottom-2 z-30 grid size-8 place-items-center rounded-full border border-white/15 bg-black/60 text-ink-muted backdrop-blur transition-colors hover:text-ink"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="mt-10 max-w-xl">
          <GlassSlideToConfirm
            fillClassName="bg-accent text-white"
            pendingLabel="Deleting"
            successLabel="Deleted"
            onConfirm={() => {
              dispatch({ type: 'collection:delete', id: collection.id })
              notify.success(`“${collection.name}” deleted`, {
                action: {
                  label: 'Undo',
                  onClick: () => dispatch({ type: 'collection:restore', collection }),
                },
              })
              navigate(screenPath.collections())
            }}
          >
            Slide to delete this reel
          </GlassSlideToConfirm>
        </div>

        <GlassDialog open={renaming} onOpenChange={(value) => !value && setRenaming(false)}>
          <GlassDialogContent>
            <GlassDialogTitle>Rename reel</GlassDialogTitle>
            <GlassDialogDescription>The posts inside stay exactly where they are.</GlassDialogDescription>
            <input
              autoFocus
              value={name}
              onChange={(event) => setName(event.target.value)}
              aria-label="Reel name"
              className="mt-5 h-11 w-full rounded-xl border border-white/12 bg-black/35 px-3.5 text-[13.5px] text-ink outline-none focus-visible:border-accent/60"
            />
            <GlassDialogFooter>
              <GlassDialogClose>Cancel</GlassDialogClose>
              <GlassDialogClose
                variant="solid"
                onClick={() => {
                  dispatch({ type: 'collection:rename', id: collection.id, name })
                  notify.success('Reel renamed')
                }}
              >
                Save
              </GlassDialogClose>
            </GlassDialogFooter>
          </GlassDialogContent>
        </GlassDialog>

        <CollectDialog post={collect} onClose={() => setCollect(null)} />
      </Screen>
    )
  }

  return (
    <Screen>
      <SectionHead
        eyebrow="Collections"
        title="Your reels"
        count={`${state.collections.length} reels`}
        actions={
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="inline-flex h-10 items-center gap-2 rounded-full bg-accent px-4 text-[12.5px] font-semibold text-white transition-colors hover:bg-[#ff1a25]"
          >
            <Plus size={14} /> New reel
          </button>
        }
      >
        A reel is a hand-picked sequence: late-night clips, film references, the things you mean to send to
        someone.
      </SectionHead>

      {state.collections.length === 0 ? (
        <EmptyState
          icon={Folder}
          title="No reels yet"
          action={
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="rounded-full bg-accent px-4 py-2 text-[12.5px] font-semibold text-white"
            >
              Make the first one
            </button>
          }
        >
          Group posts into a sequence you can play on its own.
        </EmptyState>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {state.collections.map((entry) => {
            const inside = entry.postIds.map((id) => byId.get(id)).filter((post): post is Post => !!post)
            const covers = inside.slice(0, 3)
            return (
              <button
                key={entry.id}
                type="button"
                onClick={() => navigate(screenPath.collections(entry.id))}
                className="group relative isolate flex flex-col overflow-hidden rounded-3xl border border-white/8 bg-cinema-2/80 p-3 text-left transition-colors hover:border-white/18"
              >
                <div className="grid h-40 grid-cols-3 gap-1.5 overflow-hidden rounded-2xl bg-black/40">
                  {covers.length ? (
                    covers.map((post) => (
                      <img
                        key={post.id}
                        src={smallImage(posterOf(post)) || undefined}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        className="size-full bg-black object-contain opacity-90"
                      />
                    ))
                  ) : (
                    <div className="col-span-3 grid place-items-center">
                      <span className="label">Empty reel</span>
                    </div>
                  )}
                </div>
                <div className="mt-3 flex items-end justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-display text-2xl tracking-wide text-ink uppercase">{entry.name}</p>
                    <p className="font-mono text-[10px] tracking-[0.12em] text-ink-faint uppercase">
                      {compact(entry.postIds.length)} posts
                    </p>
                  </div>
                  <span className="grid size-8 place-items-center rounded-full border border-white/12 bg-white/[0.05] text-ink-muted transition-colors group-hover:text-ink">
                    <Play size={13} fill="currentColor" />
                  </span>
                </div>
              </button>
            )
          })}
        </div>
      )}

      <NewCollectionDialog open={creating} onClose={() => setCreating(false)} />
      <CollectDialog post={collect} onClose={() => setCollect(null)} />
    </Screen>
  )
}
