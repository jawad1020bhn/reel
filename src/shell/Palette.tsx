import { ArrowRight, CornerDownLeft, Search, Volume2, VolumeX } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'

import { DESTINATIONS } from '@/components/ui'
import type { Post } from '@/data/types'
import { excerpt, titleOf } from '@/lib/format'
import { useRouter, screenPath } from '@/router'
import { useStore } from '@/store'

interface Result {
  id: string
  label: string
  hint: string
  icon: React.ReactNode
  run: () => void
  group: 'Sections' | 'Library' | 'Creators' | 'Actions'
}

/** ⌘K: sections, posts, creators and the few global actions, in one glass pane. */
export function Palette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { navigate } = useRouter()
  const { visible, state, dispatch } = useStore()
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  const input = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (!open) return
    setQuery('')
    setCursor(0)
    const timer = window.setTimeout(() => input.current?.focus(), 40)
    return () => window.clearTimeout(timer)
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const needle = query.trim().toLowerCase()

  const results = useMemo<Result[]>(() => {
    const go = (path: string) => () => {
      navigate(path)
      onClose()
    }

    const sections: Result[] = DESTINATIONS.filter(
      (destination) => !needle || destination.label.toLowerCase().includes(needle) || destination.hint.toLowerCase().includes(needle),
    ).map((destination) => ({
      id: `section:${destination.value}`,
      label: destination.label,
      hint: destination.hint,
      icon: <destination.icon size={15} />,
      group: 'Sections',
      run: go(destination.path),
    }))

    let posts: Result[] = []
    let creators: Result[] = []
    if (needle) {
      posts = visible
        .filter((post) => {
          const haystack = `${titleOf(post)} ${post.text} ${post.author.username} ${post.hashtags.join(' ')}`.toLowerCase()
          return haystack.includes(needle)
        })
        .slice(0, 5)
        .map((post: Post): Result => ({
          id: `post:${post.id}`,
          label: titleOf(post),
          hint: `${excerpt(post, 60)} · @${post.author.username}`,
          icon: <ArrowRight size={15} />,
          group: 'Library' as const,
          run: go(screenPath.viewer(post.id)),
        }))

      creators = [...new Set(visible.map((post) => post.author.username))]
        .filter((username) => username.toLowerCase().includes(needle.replace(/^@/, '')))
        .slice(0, 4)
        .map((username): Result => ({
          id: `creator:${username}`,
          label: `@${username}`,
          hint: 'Creator',
          icon: <ArrowRight size={15} />,
          group: 'Creators' as const,
          run: go(screenPath.creator(username)),
        }))
    }

    const actions: Result[] = ([
      {
        id: 'action:shuffle',
        label: 'Shuffle the library',
        hint: 'Play something at random',
        icon: <ArrowRight size={15} />,
        group: 'Actions',
        run: go(`${screenPath.watch()}?shuffle=1`),
      },
      {
        id: 'action:mute',
        label: state.prefs.muted ? 'Unmute playback' : 'Mute playback',
        hint: 'Also on M',
        icon: state.prefs.muted ? <Volume2 size={15} /> : <VolumeX size={15} />,
        group: 'Actions',
        run: () => {
          dispatch({ type: 'prefs', patch: { muted: !state.prefs.muted } })
          onClose()
        },
      },
    ] as Result[]).filter((action) => !needle || action.label.toLowerCase().includes(needle))

    return [...sections, ...posts, ...creators, ...actions]
  }, [navigate, needle, onClose, state.prefs.muted, dispatch, visible])

  const flat = results
  const active = Math.min(cursor, Math.max(0, flat.length - 1))

  if (!open) return null

  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center px-4 pt-[12vh]" role="dialog" aria-modal="true" aria-label="Search the library">
      <button type="button" aria-label="Close search" onClick={onClose} className="absolute inset-0 bg-black/65 backdrop-blur-sm" />
      <div className="glass-deep relative w-full max-w-xl overflow-hidden rounded-3xl">
        <div className="flex items-center gap-2.5 border-b border-white/8 px-4">
          <Search size={17} className="shrink-0 text-ink-faint" />
          <input
            ref={input}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setCursor(0)
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault()
                setCursor((current) => Math.min(flat.length - 1, current + 1))
              } else if (event.key === 'ArrowUp') {
                event.preventDefault()
                setCursor((current) => Math.max(0, current - 1))
              } else if (event.key === 'Enter') {
                event.preventDefault()
                flat[active]?.run()
              }
            }}
            placeholder="Search posts, creators, sections…"
            aria-label="Search the library"
            className="h-14 w-full bg-transparent text-[14px] text-ink outline-none placeholder:text-ink-faint"
            spellCheck={false}
          />
          <kbd className="rounded border border-white/12 px-1.5 py-0.5 font-mono text-[9.5px] text-ink-faint">ESC</kbd>
        </div>

        <div className="max-h-[54vh] overflow-y-auto p-2">
          {flat.length === 0 && (
            <p className="px-3 py-8 text-center text-[13px] text-ink-muted">Nothing in the library matches that.</p>
          )}
          {flat.map((result, index) => {
            const previous = flat[index - 1]
            const heading = !previous || previous.group !== result.group ? result.group : null
            return (
              <div key={result.id}>
                {heading && <p className="label px-3 pb-1 pt-3">{heading}</p>}
                <button
                  type="button"
                  onClick={result.run}
                  onMouseEnter={() => setCursor(index)}
                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                    index === active ? 'bg-white/10 text-ink' : 'text-ink-muted hover:bg-white/[0.06]'
                  }`}
                >
                  <span className={index === active ? 'text-accent-text' : 'text-ink-faint'}>{result.icon}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px]">{result.label}</span>
                    <span className="block truncate text-[11.5px] text-ink-faint">{result.hint}</span>
                  </span>
                  {index === active && <CornerDownLeft size={13} className="text-ink-faint" />}
                </button>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
