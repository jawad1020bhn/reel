# XReels agent guide

## Working method: Superpowers 7.0.2

The **Superpowers** skill library is vendored at `plug-ins/superpowers/`
(install notes: `plug-ins/superpowers/SOURCE.md`). Each skill is linked into
`.claude/skills/<name>`, and `.claude/settings.json` registers its SessionStart
hook, so sessions start with the `using-superpowers` bootstrap. Read
`plug-ins/superpowers/skills/using-superpowers/SKILL.md` if it did not load.

- Use it for process, not for product: **brainstorming** before building
  anything non-trivial, **writing-plans** for multi-step work,
  **test-driven-development** (`npm run test:unit` / `test:ui`),
  **systematic-debugging** for failing tests, **verification-before-completion**
  before claiming something is fixed, and **requesting-code-review** before a PR.
- Keep `docs/superpowers/plans/` and `docs/superpowers/specs/` for those
  artifacts. Plans and workspaces are agent state: `.superpowers/` and
  `.worktrees/` stay out of Git and out of deploys (`.vercelignore`).
- Superpowers does not override this file, `PRODUCT.md`, or `DESIGN.md`. Plain
  JavaScript + CSS with no build step, the `XR.define`/manifest rules, the CSP,
  and the Private Cinema direction all still apply. Skip the heavyweight
  workflow for one-line fixes, and say so.
- `npm run check` now ends with `node tools/lint-plugin-skills.mjs`, which
  verifies skill frontmatter, the `.claude/skills` links, relative links inside
  the skills, and that the SessionStart hook still emits valid JSON.

## Frontend craft: Impeccable

For frontend work, use the installed **Impeccable 4.6.0** skill:
`.claude/skills/impeccable/SKILL.md`. Read `PRODUCT.md` and `DESIGN.md` first.
For mobile changes, load its `reference/adapt.md`; for final refinements, load
`reference/polish.md`. Preserve the Private Cinema direction unless the user
explicitly asks to replace it. Do not regenerate the existing product/design
files as a setup step.

- App runtime stays vanilla JavaScript (`XR.define`) and plain CSS, with no
  build step. New app files must be registered in `src/manifest.js`.
- Keep `file://` support and the existing CSP. Live Mode is optional and is not
  configured here; do not silently relax CSP to enable it.
- `npm run check` verifies architecture/manifest dependencies and the plugin install.
- `npm ci` installs **dev-only** browser test tools, not app dependencies.
- `IMPECCABLE_BROWSER=/path/to/chrome npm run test:ui` runs isolated synthetic
  media tests, real touch input in Chromium, and scoped accessibility checks.
- Serve the project, then run `npm run audit:ui`; point `IMPECCABLE_BROWSER` at
  Chrome/Chromium. Static-only: `npm run audit:ui -- --static`. A failed URL
  scan is an incomplete audit, not a pass.
- Keep `.audit/`, browser binaries, private library exports, and local agent
  state out of Git. Only deliberate brand-font exceptions are configured.

See `OVERHAUL.md` for installed tooling, changes, evidence, and remaining
physical-device validation.

## Third-party skills

- `impeccable` (Apache-2.0) — `.claude/skills/impeccable/`.
- `superpowers` (MIT, `obra/superpowers` 7.0.2) — `plug-ins/superpowers/`,
  linked into `.claude/skills/`. Licenses ship next to each skill.
