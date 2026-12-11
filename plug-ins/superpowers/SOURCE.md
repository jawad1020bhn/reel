# Superpowers installation

Vendored from `obra/superpowers`, version **7.0.2** (tag `v7.0.2`, commit
`22f0b463e7a5e579904dd6211a520321035526f7`, released 2026-11-03), MIT-licensed
by Jesse Vincent. Copied from the GitHub source archive of that tag:
`skills/`, `hooks/`, `LICENSE`, `README.md`, `.claude-plugin/plugin.json`, and
`.gitattributes` (kept so line endings of the hook scripts stay LF).

Upstream harness-specific installers (`.codex-plugin/`, `.cursor-plugin/`,
`.opencode/`, `.antigravity-plugin/`, `.pi/`, `tests/`, `docs/`, and the
release scripts) were **not** copied. They are not used here and the project's
agent runtime is Claude Code / Arena. Get them from upstream if another harness
ever needs this plugin.

## What is registered

- **Skills.** All 15 skill folders live in `plug-ins/superpowers/skills/`.
  `.claude/skills/<name>` is a relative symlink for each one, so the skills are
  discovered exactly like the existing `impeccable` skill while their content
  stays in one place. Do not copy a skill into `.claude/skills/` — edit it here.
- **Session bootstrap.** `.claude/settings.json` registers upstream's
  `SessionStart` hook (`hooks/session-start` via `hooks/run-hook.cmd`), which
  injects `skills/using-superpowers/SKILL.md` into each session. It reads the
  skill relative to the hook, writes one JSON object, and exits 0 even when
  `using-superpowers` is unreadable, so it cannot fail a session start.
- **Plugin manifest.** `.claude-plugin/plugin.json` is upstream's manifest,
  unmodified, so `plug-ins/superpowers` can also be pointed at as a local
  plugin root.

## Agent runtime artifacts (not committed)

- `.superpowers/sdd/` — per-plan workspaces created by
  `skills/subagent-driven-development/scripts/sdd-workspace`. Ignored in Git.
- `.worktrees/` — the location `skills/using-git-worktrees` uses. Ignored.
- Plan/spec output defaults to `docs/superpowers/plans/` and
  `docs/superpowers/specs/`. This repository keeps prose at the root
  (`DESIGN.md`, `MOBILE.md`, …), so prefer `docs/superpowers/` as upstream
  ships it unless asked otherwise.
- `.vercelignore` keeps `plug-ins/`, `docs/`, and the agent state out of
  production deploys. These are development-time instructions, not app assets.

## Updating

Re-download the tag archive, copy the same paths over
`plug-ins/superpowers/`, re-create the `.claude/skills/` symlinks only if
upstream added or renamed a skill, and update this file plus `OVERHAUL.md`.
Verify with `node tools/lint-plugin-skills.mjs` (skill frontmatter, links
resolve, manifest agrees with the skill list) and by starting a session to see
the `You have superpowers` bootstrap.
