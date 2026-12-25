/* Bundles the jsdom app smoke test with the esbuild that ships inside Vite. */

import { build } from 'esbuild'
import { mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'

/* The bundle lives inside the repo so `jsdom` resolves from node_modules; it is
   gitignored with the rest of node_modules. */
const dir = join(process.cwd(), 'node_modules', '.saves-test')
await mkdir(dir, { recursive: true })
const outfile = join(dir, 'app.test.mjs')

try {
  await build({
    entryPoints: ['tests/app.test.tsx'],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    jsx: 'automatic',
    external: ['jsdom'],
    /* main.tsx imports the stylesheet; the smoke test wants the app, not the CSS. */
    loader: { '.css': 'empty' },
    outfile,
    logLevel: 'warning',
    define: {
      'import.meta.env.DEV': 'true',
      'import.meta.env.PROD': 'false',
    },
  })
  const run = spawnSync(process.execPath, [outfile], {
    stdio: 'inherit',
    env: { ...process.env, SAVES_ROOT: process.cwd() },
  })
  if (run.signal) console.log(`test process ended with signal ${run.signal}`)
  process.exitCode = run.status ?? 1
} finally {
  if (!process.env.SAVES_KEEP_BUNDLE) await rm(dir, { recursive: true, force: true })
  else console.log(`bundle kept at ${outfile}`)
}
