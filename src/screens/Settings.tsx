import { Info, SlidersHorizontal } from 'lucide-react'

import { GlassSlideToConfirm, GlassTabs } from '@/components/liquid-glass'
import { RangeSlider } from '@/components/liquid-glass/controls/RangeSlider'
import { Switch } from '@/components/liquid-glass/controls/Switch'
import { GlassSelect } from '@/components/liquid-glass/glass-select'
import { toast } from '@/components/liquid-glass/glass-toast'
import { DESTINATIONS } from '@/components/ui'
import { useDerived, useStore } from '@/store'

import { Screen } from './shared'

export function SettingsScreen() {
  const { state, dispatch, catalog, reload } = useStore()
  const derived = useDerived()
  const prefs = state.prefs

  const patch = (values: Partial<typeof prefs>): void => dispatch({ type: 'prefs', patch: values })

  const setMotion = (reduce: boolean): void => {
    patch({ reduceMotion: reduce })
    document.documentElement.dataset.motion = reduce ? 'reduce' : 'full'
  }

  return (
    <Screen>
      <header className="pb-6 pt-2">
        <p className="label">Settings</p>
        <h1 className="display mt-1.5 text-[clamp(2.2rem,5vw,3.4rem)] text-ink">How it behaves</h1>
        <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-ink-muted">
          Everything here is stored in this browser. No account, no sync, no server to ask.
        </p>
      </header>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="glass rounded-3xl p-5">
          <div className="flex items-center gap-2">
            <SlidersHorizontal size={15} className="text-ink-muted" />
            <h2 className="font-display text-xl tracking-wide text-ink uppercase">Playback</h2>
          </div>
          <div className="mt-4 space-y-4">
            <Switch
              label="Autoplay"
              description="Start a clip as soon as it is on screen"
              checked={prefs.autoplay}
              onChange={(checked) => patch({ autoplay: checked })}
              color="#e50914"
            />
            <Switch
              label="Start muted"
              description="Browsers only autoplay silently; M unmutes"
              checked={prefs.muted}
              onChange={(checked) => patch({ muted: checked })}
              color="#e50914"
            />
            <div className="pt-1">
              <RangeSlider
                label="Volume"
                value={Math.round(prefs.volume * 100)}
                onChange={(value) => patch({ volume: value / 100 })}
                color="#e50914"
              />
            </div>
          </div>
        </section>

        <section className="glass rounded-3xl p-5">
          <h2 className="font-display text-xl tracking-wide text-ink uppercase">Motion and light</h2>
          <div className="mt-4 space-y-4">
            <Switch
              label="Reduce motion"
              description="Springs jump instead of travelling"
              checked={prefs.reduceMotion}
              onChange={setMotion}
              color="#e50914"
            />
            <Switch
              label="Ambient light"
              description="Crimson and teal light behind the glass"
              checked={prefs.ambience}
              onChange={(checked) => patch({ ambience: checked })}
              color="#e50914"
            />
            <div>
              <p className="label mb-2">Density</p>
              <GlassTabs
                aria-label="Density"
                value={prefs.density}
                onValueChange={(value) => patch({ density: value as 'cozy' | 'compact' })}
                options={[
                  { value: 'cozy', label: 'Cozy' },
                  { value: 'compact', label: 'Compact' },
                ]}
              />
            </div>
          </div>
        </section>

        <section className="glass rounded-3xl p-5">
          <h2 className="font-display text-xl tracking-wide text-ink uppercase">Library</h2>
          <div className="mt-4 space-y-4">
            <Switch
              label="Skip unreachable posts"
              description="Leave posts whose media failed out of the feeds"
              checked={prefs.hideUnreachable}
              onChange={(checked) => patch({ hideUnreachable: checked })}
              color="#e50914"
            />
            <div>
              <p className="label mb-2">Opening screen</p>
              <GlassSelect
                label="Opening screen"
                value={prefs.defaultScreen}
                onValueChange={(value) => {
                  if (!value) return
                  patch({ defaultScreen: value as typeof prefs.defaultScreen })
                  toast.success(`Opens on ${DESTINATIONS.find((entry) => entry.value === value)?.label || value}`)
                }}
                options={DESTINATIONS.map((destination) => ({ value: destination.value, label: destination.label }))}
              />
            </div>
            <div className="flex items-center justify-between gap-3 rounded-xl border border-white/8 bg-white/[0.03] p-3">
              <div>
                <p className="text-[13px] text-ink">{catalog.posts.length.toLocaleString()} posts read</p>
                <p className="font-mono text-[10px] text-ink-faint">
                  {catalog.files.length} files · {derived.creators} creators
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  void reload()
                  toast.success('Rescanning the folder')
                }}
                className="rounded-full border border-white/12 bg-white/[0.05] px-3 py-1.5 text-[11.5px] text-ink-muted transition-colors hover:text-ink"
              >
                Rescan
              </button>
            </div>
          </div>
        </section>

        <section className="glass rounded-3xl p-5">
          <div className="flex items-center gap-2">
            <Info size={15} className="text-ink-muted" />
            <h2 className="font-display text-xl tracking-wide text-ink uppercase">This device</h2>
          </div>
          <p className="mt-3 text-[12.5px] leading-relaxed text-ink-muted">
            {derived.watched} watched posts, {derived.starred} starred, {state.collections.length} reels. Clearing is
            deliberate: nothing is deleted from the export on disk.
          </p>
          <div className="mt-4 space-y-3">
            <button
              type="button"
              onClick={() => {
                dispatch({ type: 'history:clear' })
                toast.success('History cleared')
              }}
              className="h-10 w-full rounded-full border border-white/12 bg-white/[0.05] text-[12.5px] text-ink transition-colors hover:bg-white/10"
            >
              Clear watch history
            </button>
            <GlassSlideToConfirm
              fillClassName="bg-accent text-white"
              pendingLabel="Resetting"
              successLabel="Reset"
              onConfirm={() => {
                dispatch({ type: 'reset' })
                document.documentElement.dataset.motion = 'full'
                toast.success('Preferences and activity reset')
              }}
            >
              Slide to reset everything on this device
            </GlassSlideToConfirm>
          </div>
        </section>
      </div>

      <section className="glass mt-4 rounded-3xl p-5">
        <p className="label">About</p>
        <p className="mt-2 max-w-3xl text-[12.5px] leading-relaxed text-ink-muted">
          <span className="text-ink">saves</span> — a private, local-first cinema for your bookmarks. This UI is a
          from-scratch rebuild in React 19, Tailwind CSS v4 and{' '}
          <a
            href="https://github.com/bilalgursen/liquid-glass"
            target="_blank"
            rel="noreferrer noopener"
            className="text-accent-text underline decoration-accent/40 underline-offset-2"
          >
            Liquid Glass UI
          </a>
          , whose WebGL2 glass components are vendored verbatim under{' '}
          <code className="font-mono text-ink">src/components/liquid-glass</code>. Display type is Bebas Neue, body
          type Geist, labels Geist Mono. Palette: near-black with a single crimson accent.
        </p>
        <p className="mt-2 font-mono text-[10px] tracking-[0.12em] text-ink-faint uppercase">
          v2.0 · static bundle · no server · the legacy vanilla implementation is kept under legacy/
        </p>
      </section>
    </Screen>
  )
}
