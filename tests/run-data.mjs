/* Bundle the data test with the esbuild that ships inside Vite, then run it in
   Node. Keeps the test in TypeScript without adding a test runner dependency. */

import { build } from 'esbuild'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'

const dir = await mkdtemp(join(tmpdir(), 'saves-test-'))
const outfile = join(dir, 'data.test.mjs')

try {
  await build({
    entryPoints: ['tests/data.test.ts'],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    outfile,
    logLevel: 'warning',
  })
  const run = spawnSync(process.execPath, [outfile], {
    stdio: 'inherit',
    env: { ...process.env, SAVES_ROOT: process.cwd() },
  })
  process.exitCode = run.status ?? 1
} finally {
  await rm(dir, { recursive: true, force: true })
}
