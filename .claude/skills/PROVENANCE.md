# Installed skill packs — provenance and licenses

89 design/UI skills from 11 sources are installed with the `skills` CLI
(`npx skills@1.13.1 add <owner>/<repo> -p -y -a claude-code --skill '*'`), run
from the repository root. The CLI copies each skill folder into
`.claude/skills/<name>/` and pins every skill (source, commit, path, hash) in
[`skills-lock.json`](../../skills-lock.json) (format version 2).

## Source packs

| Upstream repo | Installed skills | Count | License | License file |
|---|---|---|---|---|
| [hamen/material-3-skill](https://github.com/hamen/material-3-skill) | `material-3` | 1 | MIT (CWTI Ltd) | [`licenses/hamen-material-3-skill-LICENSE`](licenses/hamen-material-3-skill-LICENSE) |
| [allexp1/android-design](https://github.com/allexp1/android-design) | `android-design` | 1 | MIT (Alex Pritsert) + NOTICE | [`licenses/allexp1-android-design-LICENSE`](licenses/allexp1-android-design-LICENSE), [`licenses/allexp1-android-design-NOTICE`](licenses/allexp1-android-design-NOTICE) |
| [thesysdev/skills](https://github.com/thesysdev/skills) (official OpenUI) | `openui` | 1 | no LICENSE file in the repo; the OpenUI project (`thesysdev/openui`) is Apache-2.0 | none shipped |
| [android/skills](https://github.com/android/skills) (Google, official) | 46 platform skills — see below | 46 | Apache-2.0 | [`licenses/android-skills-LICENSE.txt`](licenses/android-skills-LICENSE.txt) |
| [plugin87/ux-ui-agent-skills](https://github.com/plugin87/ux-ui-agent-skills) | 26 design-system skills — see below | 26 | MIT (Thientan Soparat) | [`licenses/plugin87-ux-ui-agent-skills-LICENSE`](licenses/plugin87-ux-ui-agent-skills-LICENSE) |
| [pbakaus/impeccable](https://github.com/pbakaus/impeccable) | `impeccable` 4.13.22 | 1 | Apache-2.0 | [`licenses/pbakaus-impeccable-LICENSE`](licenses/pbakaus-impeccable-LICENSE), [`licenses/pbakaus-impeccable-NOTICE.md`](licenses/pbakaus-impeccable-NOTICE.md) |
| [anthropics/skills](https://github.com/anthropics/skills) | `frontend-design` | 1 | Apache-2.0 | `frontend-design/LICENSE.txt` ships inside the skill folder |
| [emilkowalski/skills](https://github.com/emilkowalski/skills) | `animation-vocabulary`, `break-ui`, `choreograph`, `emil-design-eng`, `fix-layout-shift`, `improve-animations`, `mobile-native` | 7 | MIT (Emil Kowalski) | [`licenses/emilkowalski-skills-LICENSE`](licenses/emilkowalski-skills-LICENSE) |
| [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills) | `web-design-guidelines` | 1 | MIT (stated in README; no LICENSE file in the repo) | none shipped |
| [nextlevelbuilder/ui-ux-pro-max-skill](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) | `ui-ux-pro-max` | 1 | MIT (Next Level Builder) | [`licenses/nextlevelbuilder-ui-ux-pro-max-skill-LICENSE`](licenses/nextlevelbuilder-ui-ux-pro-max-skill-LICENSE) |
| [julianoczkowski/designer-skills](https://github.com/julianoczkowski/designer-skills) | `brief-to-tasks`, `design-brief`, `information-architecture` | 3 | Apache-2.0 | [`licenses/julianoczkowski-designer-skills-LICENSE`](licenses/julianoczkowski-designer-skills-LICENSE) |

Pinned commits (see `skills-lock.json` for the full per-skill hash):

| Source | Commit |
|---|---|
| hamen/material-3-skill | `14385f2bf3804d8779f8b4db2604211f1e70b4c1` |
| allexp1/android-design | `e479db911d35f3e5366d4776b0820cf1813a3565` |
| thesysdev/skills | `5e5ff43cb69752fbbd930f81325b678a87f93a63` |
| android/skills | `c3391a1fd07434c7d4e4b34838cbca26e5f569d0` |
| plugin87/ux-ui-agent-skills | `615d3196cb8d69641df11424bf77111712619dfb` |
| pbakaus/impeccable | `98b3a9d307d5e2477bac5fba66b557c8728bf3ad` |
| anthropics/skills | `719bc4d770751e89b8937629f83a2f87bcdef070` |
| emilkowalski/skills | `3ee2f065beba5b627beba0217d79d17b9c2a8423` |
| vercel-labs/agent-skills | `18e8440f8e9eebe072fe1617bf19af957e942a97` |
| nextlevelbuilder/ui-ux-pro-max-skill | `c5bf3c9af7498dd38ffc0cf74b3c244208d42ea6` |
| julianoczkowski/designer-skills | `c259656c76d9758d7ead46b0d2f125cbe84f8665` |

### android/skills — 46 official platform skills

`agp-9-upgrade`, `adaptive`, `android-cli`, `android-for-cars-parked-apps`,
`android-intent-security`, `android-jni-security`, `android-permissions-security`,
`android-profiler`, `anr-audit-and-fix`, `appfunctions`, `bitmap-memory-analyzer`,
`camerax`, `compose-m2-to-m3-migration`, `credential-holder`, `credential-issuer`,
`credential-verifier`, `display-glasses-with-jetpack-compose-glimmer`,
`edge-to-edge`, `engage-sdk-integration`, `glance-appwidget-updates-and-memory`,
`glance-canonical-layouts`, `ink-app-builder`, `ink-custom-brush-builder`,
`ios-to-android`, `jetpack-compose-performance`, `leanback-to-compose-tv-migration`,
`litert-lm`, `litert-runtime`, `media3-cast-integration`,
`migrate-xml-views-to-jetpack-compose`, `ml-kit-genai-decision`,
`ml-kit-genai-embedding`, `ml-kit-genai-prompt-api`, `mlkit-agent-api`,
`navigation-3`, `navigation-event`, `phone-number-verification`,
`play-billing-library-version-upgrade`, `play-policy-insights`,
`projected-hardware`, `r8-analyzer`, `restore-credentials`, `testing-setup`,
`verified-email`, `wear-compose-m3`, `wear-widgets`.

### plugin87/ux-ui-agent-skills — 26 design-system skills

`a11y-audit`, `apply-aesthetic`, `brandkit`, `critique`, `data-dashboard`,
`design-code`, `design-component`, `design-doctrine`, `design-qa`,
`design-review`, `design-screen`, `design-tokens`, `figma-integration`, `gate`,
`governance`, `grill-me`, `image-to-code`, `migrate-design-system`, `observe`,
`performance`, `prototype`, `redesign`, `scaffold-project`, `ship`,
`token-build`, `ux-writing`.

## Notes

- **Impeccable is CLI-managed.** The earlier vendored 4.6.0 copy (with its
  `SOURCE.md`) was replaced on 2026-12-30 by the CLI-installed 4.13.22 from
  `pbakaus/impeccable`, pinned in `skills-lock.json`. Its Apache-2.0 license and
  third-party notices now live in `licenses/`. The platform engine is still not
  committed (`scripts/bin/` stays ignored); the launcher downloads it when needed.
- **OpenUI upstream has no license file.** `thesysdev/skills` ships `README.md`
  and the `openui` skill only; the OpenUI project itself (`thesysdev/openui`) is
  Apache-2.0. Treat the skill text as upstream-provided guidance; verify before
  redistributing it on its own.
- **vercel-labs has no license file either.** `web-design-guidelines` comes from a
  repo whose README states MIT; the skill bundles Vercel's Web Interface Guidelines
  snapshot (`references/command.md`).
- **plugin87 runs in guidance-only mode.** Only the skill folders were copied,
  not the kit's `tokens/`, `components/`, `scripts/`, gates or hooks — on purpose:
  this repository has its own gates (`npm run check`, `npm run test:unit`,
  `npm run audit:ui`), no build step, and no design-system kit. Those skills say
  to declare "Guidance-only mode" and claim no measured numbers; see
  `.claude/agents/design-skills-manager.md`.
- **No hooks, platform binaries, or auto-run scripts were installed.** The CLI
  copies skill folders only. The non-Markdown files are reference code inside skill
  folders (`.kt`, `.py`, `.xml`, `.json`, `.pftxt`, `.toml`, `.csv`), Impeccable's
  launcher and detector data, `ui-ux-pro-max`'s search data/scripts (Python 3,
  stdlib only, run only when that skill is used), and
  `material-3/.claude-plugin/plugin.json`; `android-design/.living/` is that
  skill's own integrity-hash sidecar (do not edit its `SKILL.md`).
- **Consult-only additions (2026-12-30).** `frontend-design` (anthropics baseline),
  the seven emilkowalski motion/mobile skills, `web-design-guidelines`,
  `ui-ux-pro-max` and the three julianoczkowski process/IA skills are layered
  under the existing primary skills — see the routing table in
  `.claude/agents/design-skills-manager.md`. They never replace `impeccable`
  (frontend craft) or `android/skills` (platform facts), and repo law still wins.
- **Deliberately not installed (and why).** Evaluated on 2026-12-30 against the
  76-skill set and README §5:
  - `Nutlope/hallmark` — its hard "Floor" bans eyebrow labels and tracked
    capitals (README §5 uses eyebrow tokens), demands a Hallmark CSS stamp, and
    refuses existing designs; overlaps Impeccable.
  - `Leonxlnx/taste-skill` — its SKILL.md carries a `Stop` hook (this repo installs
    no hooks) and ~117 MB of reference images; overlaps Impeccable/plugin87.
  - `oil-oil/oil-ui` — full design-direction workflow overlapping Impeccable and
    plugin87 `design-screen`/`design-review`; needs Node 22+ and DESIGN.md checks.
  - `addyosmani/agent-skills` — 24 of its 26 skills are process/methodology
    (planning, TDD, spec-driven, git workflow…) which conflicts with "work
    directly" in AGENTS.md; its a11y skill duplicates plugin87 `a11y-audit`;
    `frontend-ui-engineering` is React/TSX-shaped.
  - Subsets skipped from installed sources: `nextlevelbuilder` other 6 skills
    (shadcn/Tailwind, logo generation, brand, slides, banners); `emilkowalski`
    `prototype` (name collision with plugin87), `ask-emil` (meta router),
    `apple-design`, `pick-ui-library`/`gestures` (library pushes), `write-swift`,
    `animate-expo`, `ask-sonner`, `learn-taste`, `ui-research`; `vercel-labs`
    other 8 (React/Next.js/Vercel-CLI); `anthropics/skills` other 19 (Anthropic
    brand, light themes, React artifacts, office docs); `julianoczkowski`
    `design-review`/`design-tokens`/`grill-me`/`frontend-design` (name collisions)
    and `design-flow` (orchestrator).
- **Removed on 2026-12-30:** NI3singh/android-compose-design-skill
  (`android-compose-design`) and its license file, at the user's request.
- **Repo law wins over every skill.** README §1 (hard constraints) and §5 (design
  law), `styles/tokens.css`, `AGENTS.md`, and `tools/lint-*.mjs` override any skill.
  See `.claude/agents/design-skills-manager.md` for the routing and precedence rules.

## Maintenance

```bash
npx skills@1.13.1 list                 # list installed project skills
npx skills@1.13.1 check                # compare against skills-lock.json (no changes)
npx skills@1.13.1 update -p -y         # update all project skills (only when asked)
npx skills@1.13.1 install -p -y        # restore exactly what the lockfile pins
```

Only update when the user asks; a skill update is a content change to
`.claude/skills/` and is reviewed like any other change. `.claude/` is excluded
from the Vercel deployment (`.vercelignore`), so these files never ship to the
static host.