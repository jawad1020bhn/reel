# XReels agent guide

## Working method

No third-party methodology plugin. Work directly, and let the repository's own
conventions decide the process:

- **Read `README.md` before writing.** It is the whole documentation now: constraints,
  layers, data, commands, design law, deployment. Then read the module you are about to
  change.
- **Test what you decide.** Anything with a decision in it — a gesture, a filter, a rule —
  goes in a pure module with a test that calls it, rather than being provable only by
  clicking. `npm run test:unit` is the gate; `tools/lint-*.mjs` behind `npm run check`.
- **Say what was not verified.** If a change is real only on a device, say so in the PR.

## Frontend craft: Impeccable

For frontend work, use the installed **Impeccable 4.13.22** skill:
.claude/skills/impeccable/SKILL.md`. Read `README.md` §5 first.
For mobile changes, load its `reference/adapt.md`; for final refinements, load
`reference/polish.md`. Preserve the **Obsidian Pulse** direction (Edition 05, README §5):
obsidian surfaces, one chartreuse `--signal`, Geist everywhere (Geist Mono
for data only), sentence case, ≥12px functional text, flat ambient tints
(no live blur / `backdrop-filter` over media). The owner brief explicitly
replaced the Edition 03 "Private Cinema" direction — do not resurrect warm
ink, paper ivory, crimson, Bebas Neue, mono-uppercase microtype, hairline
ledgers, numbered mastheads or console docks. `tools/lint-edition05.mjs`
(enforced by `npm run check`) guards the paint law. Do not regenerate the existing product/design
files as a setup step.

- App runtime stays vanilla JavaScript (`XR.define`) and plain CSS, with no
  build step. New app files must be registered in `src/manifest.js`.
- Keep `file://` support and the existing CSP. Live Mode is optional and is not
  configured here; do not silently relax CSP to enable it.
- `npm run check` verifies the layer rules and the mobile contract. Judge it by exit code.
- Edition 06 evidence tooling (needs a Chromium via `IMPECCABLE_BROWSER` +
  `EDITION06_LD_LIBRARY_PATH`): `tools/edition06-shots.mjs <tag>` (screen/state
  screenshots), `tools/edition06-scrolltrace.mjs <tag>` (fling/rail/Watch traces),
  `tools/edition06-matrix.mjs` (the §3.7 restoration matrix). Records live in
  `.design-edition06/` (decisions.md, traces/, shots/).
- `npm ci` installs **dev-only** browser test tools, not app dependencies.
- `IMPECCABLE_BROWSER=/path/to/chrome npm run test:ui` runs isolated synthetic
  media tests, real touch input in Chromium, and scoped accessibility checks.
- Serve the project, then run `npm run audit:ui`; point `IMPECCABLE_BROWSER` at
  Chrome/Chromium. Static-only: `npm run audit:ui -- --static`. A failed URL
  scan is an incomplete audit, not a pass.
- Keep `.audit/`, browser binaries, private library exports, and local agent
  state out of Git. Only deliberate brand-font exceptions are configured.

Nothing was verified on physical hardware; see README.md §7.

## Third-party skills

- 89 design/UI skills from eleven repos, all CLI-installed and pinned in
  `skills-lock.json`: `impeccable` 4.13.22 (pbakaus/impeccable, Apache-2.0),
  `material-3` (hamen/material-3-skill, MIT), `android-design`
  (allexp1/android-design, MIT), 46 official `android/skills` (Apache-2.0),
  26 plugin87/ux-ui-agent-skills (MIT), `openui` (thesysdev/skills; no LICENSE
  file upstream, the OpenUI project is Apache-2.0), `frontend-design`
  (anthropics/skills, Apache-2.0), 7 motion/mobile skills from emilkowalski/skills
  (MIT), `web-design-guidelines` (vercel-labs/agent-skills, MIT per README),
  `ui-ux-pro-max` (nextlevelbuilder/ui-ux-pro-max-skill, MIT), and
  `design-brief` + `information-architecture` + `brief-to-tasks`
  (julianoczkowski/designer-skills, Apache-2.0). Provenance and license texts:
  `.claude/skills/PROVENANCE.md` and `.claude/skills/licenses/`.
- The last five are consult-only: they add baseline design judgment
  (`frontend-design`), motion and mobile-web craft (emilkowalski), a11y/UX
  guidelines (`web-design-guidelines`), style/palette/font lookup
  (`ui-ux-pro-max`, never its `--design-system` token generator) and brief → IA →
  task process (julianoczkowski). They sit under `impeccable`, plugin87 and the
  Android pack in the routing table and never replace the Obsidian Pulse look or
  write `.design/*` files unless asked.
- These are reference guidance only — not a methodology plugin, and no hooks or
  binaries were installed. Repo law wins over every skill: README §1 and §5,
  `styles/tokens.css`, `tools/lint-*.mjs`, `npm run check`, `npm run test:unit`.
  This is a web PWA, not an Android or OpenUI project; the Android/Material and
  OpenUI skills are dormant unless the task is explicitly native Android/Compose
  or OpenUI.
- plugin87 runs in **guidance-only mode** here (its kit, gates and hooks are not
  installed, on purpose). Never install `ux-ui-agent-skills init`, run
  `npx @openuidev/cli create/generate/deploy`, or run `npx skills add/update`
  without an explicit user request.
- Design-skill routing: the `design-skills-manager` subagent
  (`.claude/agents/design-skills-manager.md`) picks one primary skill per task and
  resolves conflicts between packs and the repo's design law. Consult it for
  design/UI/Android/Compose/OpenUI/tokens/a11y work.
- Update path (only when asked): `npx skills@1.13.1 update -p -y`. `.claude/` is
  excluded from the Vercel deployment (`.vercelignore`).
