import { FileJson, RefreshCw, Upload } from 'lucide-react'
import { useRef, useState } from 'react'

import { GlassActionButton } from '@/components/liquid-glass'
import { toast } from '@/components/liquid-glass/glass-toast'
import { compact } from '@/lib/format'
import { useRouter, screenPath } from '@/router'
import { useStore } from '@/store'

import { Screen } from './shared'

export function ImportScreen() {
  const { catalog, reload, importFile, loading } = useStore()
  const { navigate } = useRouter()
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement | null>(null)

  const take = async (files: FileList | null): Promise<void> => {
    if (!files || !files.length) return
    setBusy(true)
    for (const file of Array.from(files)) {
      try {
        const result = await importFile(file)
        toast.success(`${compact(result.posts)} posts from ${file.name}`, {
          description: `Read as a ${result.adapter} export.`,
        })
      } catch (error) {
        toast.error(`${file.name} could not be read`, {
          description: error instanceof Error ? error.message : 'Unknown shape',
        })
      }
    }
    setBusy(false)
  }

  return (
    <Screen>
      <header className="pb-6 pt-2">
        <p className="label">Import</p>
        <h1 className="display mt-1.5 text-[clamp(2.2rem,5vw,3.4rem)] text-ink">Add an export</h1>
        <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-ink-muted">
          Drop a bookmark export to merge it into this session. X, Reddit and the app's own <code className="font-mono text-ink">saves</code>{' '}
          files are recognised; a plain array of posts is read on a best-effort basis. Nothing leaves the browser.
        </p>
      </header>

      <div
        onDragOver={(event) => {
          event.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault()
          setDragging(false)
          void take(event.dataTransfer.files)
        }}
        className={`relative grid place-items-center rounded-3xl border border-dashed p-10 text-center transition-colors ${
          dragging ? 'border-accent/70 bg-accent/10' : 'border-white/15 bg-white/[0.025]'
        }`}
      >
        <span className="grid size-14 place-items-center rounded-full border border-white/12 bg-white/[0.05] text-ink">
          <Upload size={22} />
        </span>
        <p className="display mt-4 text-2xl text-ink">{busy ? 'Reading…' : 'Drop a JSON export here'}</p>
        <p className="mt-1.5 max-w-md text-[12.5px] leading-relaxed text-ink-muted">
          or choose a file. Large exports (several MB) are parsed locally and merged by post id.
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => input.current?.click()}
            className="inline-flex h-10 items-center gap-2 rounded-full bg-accent px-4 text-[12.5px] font-semibold text-white transition-colors hover:bg-[#ff1a25]"
          >
            Choose files
          </button>
          <GlassActionButton
            pendingLabel="Rescanning"
            successLabel="Rescanned"
            onAction={reload}
            className="text-ink"
          >
            <RefreshCw size={13} className="mr-1.5 inline" /> Rescan the folder
          </GlassActionButton>
        </div>
        <input
          ref={input}
          type="file"
          accept="application/json,.json,.js"
          multiple
          className="hidden"
          onChange={(event) => {
            void take(event.target.files)
            event.target.value = ''
          }}
        />
      </div>

      <section className="mt-6">
        <div className="mb-2 flex items-end justify-between">
          <h2 className="font-display text-xl tracking-wide text-ink uppercase">Files in this library</h2>
          <span className="font-mono text-[10px] tracking-[0.12em] text-ink-faint uppercase">
            {loading ? 'reading…' : `${compact(catalog.posts.length)} posts`}
          </span>
        </div>
        <ul className="glass divide-y divide-white/6 overflow-hidden rounded-2xl">
          {catalog.files.map((file) => (
            <li key={file.name} className="flex items-center gap-3 p-3">
              <span className="grid size-9 place-items-center rounded-lg border border-white/10 bg-white/[0.04] text-ink-muted">
                <FileJson size={15} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-mono text-[12px] text-ink">{file.name}</p>
                <p className="font-mono text-[10px] tracking-[0.08em] text-ink-faint uppercase">
                  {file.adapter} · {(file.bytes / 1024).toFixed(0)} KB
                </p>
              </div>
              <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 font-mono text-[10.5px] text-ink-muted">
                {compact(file.posts)} posts
              </span>
            </li>
          ))}
          {!catalog.files.length && (
            <li className="p-4 text-[12.5px] text-ink-muted">No export files were found next to the app.</li>
          )}
        </ul>
      </section>

      {catalog.errors.length > 0 && (
        <section className="mt-4">
          <p className="label mb-2">Skipped</p>
          <ul className="glass space-y-1 rounded-2xl p-3 font-mono text-[11px] text-warn">
            {catalog.errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        </section>
      )}

      <div className="mt-6 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => navigate(screenPath.library())}
          className="inline-flex h-10 items-center rounded-full border border-white/12 bg-white/[0.05] px-4 text-[12.5px] text-ink"
        >
          See the library
        </button>
        <button
          type="button"
          onClick={() => navigate(screenPath.discover())}
          className="inline-flex h-10 items-center rounded-full border border-white/12 bg-white/[0.05] px-4 text-[12.5px] text-ink-muted"
        >
          Discover something
        </button>
      </div>

      <p className="mt-8 max-w-2xl text-[11.5px] leading-relaxed text-ink-faint">
        The deployment's own library is read from <code className="font-mono">data/x-posts*.json</code> and{' '}
        <code className="font-mono">data/r-posts.json</code>; every continuation number in the window is probed in
        parallel and merged by post id. Dropped files live in this browser session only.
      </p>
    </Screen>
  )
}
