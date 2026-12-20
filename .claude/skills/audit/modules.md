# Audit ledger

One row per audit unit. Maintained by hand: when a directory or root file appears that no row covers, add it to a row
(or a new row) before auditing - `SKILL.md` step 1 lists the check. `Last audited` and `Ticket` are stamped when a
unit's ticket is filed. Tests (`tests/`, `e2e/`) are read for intent but are not audited units. How the units are read:
`SKILL.md` in this directory.

| Unit            | Kind  | Paths                                                                                                                                                                                               | Last audited | Ticket |
| --------------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ | ------ |
| `client-app`    | code  | src/client/app.ts, src/client/canonical.ts, src/client/data.ts, src/client/router.ts                                                                                                                | 2026-12-20   | VV-592 |
| `client-grid`   | code  | src/client/grid                                                                                                                                                                                     | 2026-12-20   | VV-594 |
| `client-viewer` | code  | src/client/viewer                                                                                                                                                                                   | 2026-12-20   | VV-593 |
| `site`          | code  | src/content, src/lib, src/pages, src/layouts, src/components, src/styles, public                                                                                                                    | 2026-12-20   | VV-591 |
| `pipeline`      | code  | scripts/process                                                                                                                                                                                     | 2026-12-20   | VV-590 |
| `tooling`       | code  | scripts/favicons.ts, scripts/build-ultrahdr.sh, scripts/patches, scripts/hooks, .claude/hooks, .husky                                                                                               | 2026-12-20   | VV-586 |
| `config`        | code  | package.json, pnpm-workspace.yaml, astro.config.mjs, wrangler.jsonc, tsconfig.json, vitest.config.ts, playwright.config.ts, biome.json, knip.json, cspell.json, renovate.json, albums.yaml, .github | 2026-12-20   | VV-587 |
| `docs`          | prose | README.md, DEPLOY.md, docs                                                                                                                                                                          | 2026-12-20   | VV-588 |
| `agent`         | prose | CLAUDE.md, AGENTS.md, .claude/rules, .claude/skills, .claude/settings.json, .mcp.json                                                                                                               | 2026-12-20   | VV-589 |
