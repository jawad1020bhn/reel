# Vendored: Liquid Glass UI

This folder is **copied verbatim** from
[`bilalgursen/liquid-glass`](https://github.com/bilalgursen/liquid-glass)
(`src/components/liquid-glass/`, including `controls/`).

- Upstream commit: `38ed8b9b2792e80cc6878230f395318a9c1d4d61` (2026-12-24)
- Licence: MIT — see the upstream `LICENSE`.
- Installed with copy-paste rather than the shadcn CLI, because this project has
  no `@/`-alias registry setup and the CLI's registry endpoint is not reachable
  from the build sandbox. The files are byte-for-byte upstream.

## Rules

1. **Do not edit these files.** The look is defined by exact shader and spring
   constants; a local edit is a silent fork of the material.
2. Customise through documented props, `className`, and the kit's CSS variables
   (`--glass-tint`, `--tab-bar-accent`, …).
3. To update: re-copy the whole folder from a newer upstream commit, then bump the
   commit hash above.

Behaviour for most components comes from UI SDK (`@ui-sdk/core`,
`@ui-sdk/react`), pinned to one exact beta version in `package.json` to match the
kit's own pin.
