#!/usr/bin/env node
/* tools/lint-plugin-skills.mjs — guard for the vendored Superpowers plugin
   (plug-ins/superpowers/, see its SOURCE.md). Checks that every skill has a
   valid SKILL.md frontmatter, that the .claude/skills symlinks exist and point
   at the vendored folders, that relative links inside the skills resolve, and
   that the SessionStart hook still runs. Zero dependencies; exit 1 on failure. */
import { readFileSync, existsSync, readdirSync, lstatSync, realpathSync, statSync } from "node:fs";
import { join, dirname, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PLUGIN = join(ROOT, "plug-ins", "superpowers");
const SKILLS = join(PLUGIN, "skills");
const LINK_DIR = join(ROOT, ".claude", "skills");
const problems = [];

if (!existsSync(SKILLS)) {
  console.log("lint-plugin-skills: plug-ins/superpowers/skills missing — plugin not installed");
  process.exit(1);
}

const skillDirs = readdirSync(SKILLS).filter((n) => statSync(join(SKILLS, n)).isDirectory());

/* 1. frontmatter: name must match the folder, description must exist */
for (const name of skillDirs) {
  const file = join(SKILLS, name, "SKILL.md");
  if (!existsSync(file)) { problems.push(`skills/${name}: missing SKILL.md`); continue; }
  const text = readFileSync(file, "utf8");
  const fm = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text);
  if (!fm) { problems.push(`skills/${name}/SKILL.md: no YAML frontmatter`); continue; }
  const field = (key) => (new RegExp(`^${key}:\\s*(.+)$`, "m").exec(fm[1]) || [])[1];
  const declName = (field("name") || "").trim().replace(/^["']|["']$/g, "");
  const desc = (field("description") || "").trim();
  if (declName !== name) problems.push(`skills/${name}/SKILL.md: frontmatter name "${declName}" ≠ folder name`);
  if (!desc) problems.push(`skills/${name}/SKILL.md: missing description`);
}

/* 2. discovery links: one per skill, relative, resolving back into the plugin */
for (const name of skillDirs) {
  const link = join(LINK_DIR, name);
  if (!existsSync(link)) { problems.push(`.claude/skills/${name}: missing (run: ln -s ../../plug-ins/superpowers/skills/${name} .claude/skills/${name})`); continue; }
  if (!lstatSync(link).isSymbolicLink()) { problems.push(`.claude/skills/${name}: expected a symlink, found a real file/dir — edit plug-ins/superpowers instead`); continue; }
  const target = realpathSync(link);
  const want = realpathSync(join(SKILLS, name));
  if (target !== want) problems.push(`.claude/skills/${name}: points at ${relative(ROOT, target)}, expected ${relative(ROOT, want)}`);
}

/* 3. relative markdown links inside the skill tree must resolve */
const walk = (dir, out = []) => {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) walk(p, out); else if (p.endsWith(".md")) out.push(p);
  }
  return out;
};
let linkCount = 0;
for (const file of walk(SKILLS)) {
  /* fenced code blocks show example links (e.g. a sample skill layout); skip them */
  const text = readFileSync(file, "utf8").replace(/^ {0,3}(```|~~~)[\s\S]*?^ {0,3}\1[^\n]*$/gm, "");
  for (const m of text.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)) {
    const href = m[1];
    if (/^(https?:|mailto:|#)/.test(href)) continue;
    const path = resolve(dirname(file), href.split("#")[0]);
    linkCount++;
    if (!existsSync(path)) problems.push(`${relative(ROOT, file)}: broken relative link → ${href}`);
  }
}

/* 4. the SessionStart hook still emits valid JSON and exits 0 */
try {
  const out = execFileSync("bash", [join(PLUGIN, "hooks", "run-hook.cmd"), "session-start"], {
    cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  });
  const parsed = JSON.parse(out);
  const context = parsed?.hookSpecificOutput?.additionalContext ?? parsed?.additionalContext;
  if (typeof context !== "string" || !context.includes("You have superpowers")) {
    problems.push("hooks/session-start: output does not carry the using-superpowers bootstrap");
  }
  if (!existsSync(join(ROOT, ".claude", "settings.json"))) {
    problems.push(".claude/settings.json: missing — SessionStart hook is not registered");
  } else {
    const settings = JSON.parse(readFileSync(join(ROOT, ".claude", "settings.json"), "utf8"));
    const cmds = JSON.stringify(settings?.hooks?.SessionStart || []);
    if (!cmds.includes("plug-ins/superpowers/hooks/run-hook.cmd")) problems.push(".claude/settings.json: SessionStart hook does not call the vendored plugin");
  }
} catch (error) {
  problems.push(`hooks/session-start: ${error.message.split("\n")[0]}`);
}

console.log(`lint-plugin-skills: ${skillDirs.length} skills, ${linkCount} relative links, SessionStart hook`);
if (problems.length) { for (const p of problems) console.log("  ✖ " + p); console.log(`${problems.length} violation(s)`); process.exit(1); }
console.log("  ✓ skills and frontmatter valid; .claude/skills links resolve; relative links intact; hook emits the bootstrap");
