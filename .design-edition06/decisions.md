# Edition 06 decisions
- D1 Browser evidence route: IMPECCABLE_BROWSER convention (repo-native). This
  sandbox: @sparticuz/chromium (npm) + NSS/NSPR built from Mozilla GitHub source
  into /tmp only; harness forwards EDITION06_LD_LIBRARY_PATH. Binary/libs never committed.
- D2 Fixture: harness-served synthetic 2,000-post library (seeded), /__fx media,
  repo clip.webm for videos. One fixture for every run, before and after.
- D3 Probe honesty: headless swiftshader rig without CPU throttling understates
  scroll cost and CLS. Phase 2 gate numbers come from CDP-throttled traces;
  baseline probe is rig-relative only.
- D4 Subagents: no subagent-spawn tool in this runtime; edition06-* roles run as
  labelled passes with named artifacts (never claimed as spawned agents).
- D5 Phase discipline: no phase starts until the previous gate's evidence exists.
