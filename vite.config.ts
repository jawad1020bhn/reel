import { createHash } from 'node:crypto'
import { cpSync, createReadStream, existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, normalize } from 'node:path'

import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const ROOT = process.cwd()

/* A hash of the export as it stands now. The app stores its parsed library in
   IndexedDB under this key, so replacing the files in `data/` invalidates every
   visitor's copy by itself — no version to remember, no stale library. */
function dataVersion(): string {
  const dir = join(ROOT, 'data')
  if (!existsSync(dir)) return 'none'
  const hash = createHash('sha256')
  for (const name of readdirSync(dir).sort()) {
    hash.update(name)
    try {
      hash.update(readFileSync(join(dir, name)))
    } catch {
      /* a file that cannot be read simply does not change the version */
    }
  }
  return hash.digest('hex').slice(0, 16)
}

/* The library export (data/), the optional HLS player (vendor/) and the deployment
   config (site.config.js) are plain files that live beside the app, not modules the
   bundler should see. In dev and preview they are streamed from the repository; on
   build they are copied next to the bundle so the folder stays a static site. */
function libraryAssets(): Plugin {
  const handles = (url: string): boolean =>
    url.startsWith('/data/') || url.startsWith('/vendor/') || url === '/site.config.js'

  const types: Record<string, string> = {
    '.json': 'application/json; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
  }

  const serve = (req: { url?: string }, res: any, next: () => void): void => {
    const url = (req.url || '').split('?')[0]
    if (!handles(url)) return next()
    const file = normalize(join(ROOT, decodeURIComponent(url.slice(1))))
    if (!file.startsWith(ROOT) || !existsSync(file) || !statSync(file).isFile()) return next()
    res.setHeader('Content-Type', types[extname(file)] || 'application/octet-stream')
    res.setHeader('Cache-Control', 'no-cache')
    createReadStream(file).pipe(res)
  }

  return {
    name: 'saves-library-assets',
    configureServer(server) {
      server.middlewares.use(serve)
    },
    configurePreviewServer(server) {
      server.middlewares.use(serve)
    },
    closeBundle() {
      const out = join(ROOT, 'dist')
      if (!existsSync(out)) return
      for (const name of ['data', 'vendor', 'assets']) {
        const from = join(ROOT, name)
        if (existsSync(from)) cpSync(from, join(out, name), { recursive: true })
      }
      const site = join(ROOT, 'site.config.js')
      if (existsSync(site)) cpSync(site, join(out, 'site.config.js'))
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), libraryAssets()],
  resolve: {
    alias: { '@': join(ROOT, 'src') },
  },
  /* The app is previewed through a proxy host and deployed behind others, so the
     dev server must accept whatever Host header it is reached with. */
  server: { host: true, port: 5173, strictPort: false, allowedHosts: true },
  preview: { host: true, allowedHosts: true },
  define: {
    __DATA_VERSION__: JSON.stringify(dataVersion()),
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 4500,
  },
})
