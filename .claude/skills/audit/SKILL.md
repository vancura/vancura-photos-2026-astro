---
name: audit
description:
  Run the read-only, unit-by-unit quality audit of the repo - one Opus reader per unit (client, grid, viewer, site,
  pipeline, tooling, config, docs, agent files) applying the review checklist and the ponytail cut tags, verified
  findings filed as one Linear ticket per unit under a dated umbrella in the vancura.photos project, and the audit
  ledger stamped. Use when the user asks to "audit the repo", "audit <unit>", or when a unit's ledger date is old. Takes
  an optional unit key.
---

# Repo audit

A diff review (`/review`) looks at what changed. This skill looks at what is there: every non-test source and prose
unit, against the repo's own rules, with the over-engineering pass on top. The output is Linear tickets, never edits -
the fixes get their own sessions (or `/audit-fix`) from each ticket's starting prompt. Ported from blit386's `/audit`.

## Fixed parts

- **The ledger is `modules.md` next to this file**: one row per unit, its paths, last audit date and ticket.
- **The reader brief is `brief.md` next to this file**: a common part plus a module-part template. Send the file content
  verbatim and fill the template; do not paraphrase it into the prompt.

## Step 1 - scope

1. Check the ledger still covers the tree: every tracked file outside `tests/`, `e2e/`, `photos/`, `manifest.json`,
   `pnpm-lock.yaml` and the meta files (`.editorconfig`, `.gitattributes`, `.gitignore`, `.prettierignore`,
   `.lintstagedrc.json`, `.nvmrc`, `.env.example`, `LICENSE`, `commitlint.config.js`, `prettier.config.js`, `.zed/`)
   must sit under a path in some row. `git ls-files` plus a glance at `ls src scripts` is enough. Add a missing path to
   a row before auditing; an unlisted path is a skipped path.
2. Pick the units: everything, or the units the user named. With no argument, prefer the oldest `Last audited` dates.
   Print the chosen list with dates and tickets before spawning anything.
3. One reader per unit. A unit over about 4000 lines gets split; none is today.
4. For each unit, collect the open Linear issues that touch its paths (`list_issues`, project `vancura.photos`, with a
   path or symbol query) so the module part can list them; readers confirm fixed-or-not instead of re-reporting.

## Step 2 - readers

Spawn one `Agent` per unit, all at once or in two waves (the full run is nine readers):

- `model: "opus"`, `subagent_type: "general-purpose"`, `run_in_background: true`, fresh context. The prompt is
  `brief.md` verbatim followed by the filled module part. Name the absolute scratchpad path for the report file.
- Read-only: the brief forbids edits, state-changing git and anything remote. If a hook blocks a reader's Bash command
  because its text quotes a destructive git command, the reader writes its report with the `Write` tool instead.

While readers run, do not start filing. Read each report as it lands and note duplicates across units (two readers
finding the same bug from both sides, a doc and the code it describes) so the owner is decided once.

## Step 3 - verify before filing

For every high finding, and any medium that goes in a ticket title, open the cited `file:line` yourself and confirm the
claim against the source. Drop or downgrade anything that does not hold. A reader's "confirmed with node" is evidence,
not proof. Route cross-module notes to the unit that owns the file; consolidate duplicates into one owner and mention
the other ticket.

## Step 4 - file

Use the `linear-issue` skill's house style for every ticket (team Personal, project `vancura.photos`, assignee `me`);
the summary here is not a substitute for reading it.

1. **Umbrella first**: title `Audit <YYYY-MM-DD>`, labels `umbrella` + `cleanup`, body with Background, Scope decisions,
   an empty Modules table (`| Rank | Issue | Unit | Summary |`), Predecessor (the previous audit umbrella, or "none"),
   and the closing line "No agent work on the umbrella itself".
2. **One ticket per unit with findings**, `parentId` the umbrella, labels `bug` (correctness findings) + `cleanup`
   (cuts) + area labels where they fit (`a11y`, `seo`, `perf`, `security`, `doc`, `ci`, `test`, `deploy`, `agent`).
   Priority High when the top finding is high, else Medium. Body: Background (what the unit is, size, what the reader
   ran, open tickets confirmed), Findings (numbered, bold lead sentence with `file:line` and severity, then a plain
   paragraph with trigger, verification and fix shape; end with `Below the bar:`), Cuts (tagged, with
   `net: -N lines possible`), Cross-module notes, Not checked, Out of scope, then the fenced **Starting prompt** and the
   `Model/effort/plan-mode:` line. Write `<ID>` in the prompt, then patch the real ID in with `save_issue` `patch` after
   creation. A clean unit gets no ticket, only a ledger stamp and a line in the umbrella.
3. **Umbrella row per ticket**: `| Must | VV-xxx | <unit> | <three or four clauses> |` (`Must` for High, `Should` for
   Medium), inserted before `## Predecessor` with an `insert_before` patch anchored on `\n\n## Predecessor`.
4. **Relations only where real**: `blockedBy` when a ticket cannot start before another lands, `relatedTo` for an older
   open ticket (VV-575 to VV-584 and later) a finding confirms.
5. **Stamp the ledger**: set `Last audited` and `Ticket` on each audited row in `modules.md`. The stamped ledger is a
   normal change: `/review` and `/ponytail:ponytail-review`, then a commit only when the owner asks
   (`chore(audit): stamp the <date> audit`).

## Step 5 - report

Tell the owner: ticket count and IDs, the umbrella link, the highs worth reading first, what readers could not check,
and the rough token cost. Then propose nothing more: the tickets are the work queue.

## Keeping this skill honest

- When the checklist in `.claude/skills/review/SKILL.md` changes, nothing here needs to change: `brief.md` points
  readers at it rather than copying it.
- A new top-level directory or source file means a ledger edit in the same change.
