# saves (Blood port) — agent guide

The JS PWA was removed; this repo is the Blood/Wasm implementation only
(recover the old app from git history before the removal commit on `main`).

## Read first

- `blood/DESIGN.md` — the design law (Edition 09 "Floating Chrome", refusals
  list). UI changes follow it; do not resurrect past directions.
- `blood/web/README.md` — host shell, the one deliberate patch to vendored
  `host.js` (`__savesFrame`), bootstrap flow, build.
- `README.md` — layout, build, deployment (Vercel serves repo root, `/`
  rewrites to `blood/web/index.html`).

## Structure

- `blood/core/` model/query/ranking/adapters · `blood/app/` state+update ·
  `blood/ui/` theme+widgets · `blood/features/` screens · `blood/draw.blood`
  chrome + portal routing · `blood/frame.blood` Wasm exports + JSON bridge.
- Preserve `Msg` contracts and `portal_for` routing when restyling; design
  changes are token/style-level unless a fix demands otherwise.
- `data/` is the canonical user library — never hand-edit exports.

## Blood laws that bite (learned the hard way)

- Plain param = borrow, `mut` = exclusive borrow, `move` = ownership.
  Views (`v[i]`, `for x in v`, `get_view`) are never owners: `.to_owned()`
  for view→owner, built-in `.clone()` where needed. `@derive(Clone)` and
  explicit `impl std.Clone` are rejected by the compiler.
- `KeyIn.Char{ch: u32}` takes codepoints. `try` results use `try…catch`
  or `?`, never `.Ok/.Err` matches. No `if let`. `fade_enter`/`enter_dy`/
  `rotation` are `Style` fields, not `ui.Box` fields.

## Verification reality

There is no Blood toolchain in the sandbox, so: brace/paren balance across
`blood/**/*.blood`, cross-module call/arity audits by script, and say plainly
in the PR what was not verified (the first real compile is still pending).
For UI polish, the Impeccable skill (`.claude/skills/impeccable/`) is the
house method; its engine binary may be unreachable in the sandbox — run the
playbooks manually (contrast computation, touch/focus sweeps) and say so.
