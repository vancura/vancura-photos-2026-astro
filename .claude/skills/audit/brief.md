# Audit reader brief

The orchestrator (`/audit`, see `SKILL.md`) sends this file verbatim to every reader, followed by the module part from
the template at the bottom. The common part never names a unit; the module part never restates a rule.

## Common part

You are a read-only auditor for one unit of the vancura.photos repo: an Astro static photo site on a Cloudflare Worker,
with HDR gain-map JPEGs on R2 and a local encoding pipeline. The module part names the unit key, the paths in scope and
anything extra to hunt for.

### Hard constraints

- Do not edit or create any file in the repo.
- Never run a git command that changes state (stash, checkout, switch, reset, add, commit, clean, worktree). Read-only
  git (`git log`, `git blame`, `git ls-files`, `git show`) is fine.
- Never run anything remote: no `pnpm run deploy`, no `pnpm run process` (not even with `--no-upload`, it renders for
  minutes), no `wrangler` other than `--dry-run`, no R2 or DNS calls. Never read or print `.env` or `.dev.vars`.
- Do not run the full test suite or e2e. Targeted verification only: a `node -e` one-off, `rg`, or reading the test that
  already asserts the behaviour.
- Scope is the non-test source listed in the module part. Read tests, callers and neighbours to understand intent, but
  do not report findings in them.
- Write your final report to the file named in the module part (under the scratchpad directory, outside the repo) AND
  return the same text as your final message.

### Pass 1 - rules and correctness

Read the rulebook before the unit. The audit is against these rules, not general taste:

- `CLAUDE.md` at the repo root, and every file in `.claude/rules/`
- the step-3 checklist in `.claude/skills/review/SKILL.md` (it normally reviews a diff; here treat every file in scope
  as the change)
- `docs/design.md` (the spec) and `docs/decisions.md`; for display and HDR code also `docs/spikes/browser.md` and
  `docs/spikes/pipeline.md`
- the `scripts` block of `package.json`, so every `pnpm run X` a prose unit names can be checked

For code units, hunt in this order: correctness bugs (wrong results, races, leaks, listeners or observers never removed,
state not reset between photos or navigations, off-by-one at boundaries, platform API misuse, layout shift), breaks of
the repo rules (CSS `filter` on gain-map images, render-code changes that alter the output without a `PIPELINE_VERSION`
bump, trailing slashes, `manifest.json` written anywhere but `scripts/process/`, `any`, `!` assertions, non-type-only
type imports, emoji, en or em dashes), error handling that swallows failures, input validation gaps at trust boundaries
(photo YAML, EXIF, ICC, environment, HTTP, URL parameters), and accessibility (alt text, focus, keyboard paths, live
announcements).

For prose units, hunt in this order: claims that do not match the code (every command, script name, path, option,
default and behaviour the page names must exist - verify with `rg` and the file tree), steps that would fail when
followed as written, stale dates or versions, contradictions between pages, duplicated prose that should live in one
place, broken relative links, emoji, en or em dashes. Agent files (CLAUDE.md, rules, skills) are instructions other
agents act on, so a wrong claim there is a wrong action later.

### Pass 2 - cuts

Apply the five ponytail-audit tags to the same files:

- `delete:` dead code, unused flexibility, speculative feature. Replacement: nothing.
- `stdlib:` hand-rolled thing the standard library or platform ships. Name the function.
- `native:` dependency or code doing what the platform already does. Name the feature.
- `yagni:` abstraction with one implementation, config nobody sets, layer with one caller.
- `shrink:` same logic, fewer lines. Show the shorter form.

Before calling anything dead or single-use, `rg` every caller across the whole repo, tests included. A single smoke test
or assert is never bloat. Do not re-report Pass 1 items here. For prose, `delete` means redundant paragraphs, `shrink`
the same instruction in fewer words, `yagni` a page or section nobody is pointed at.

### Verification standard

Every finding is anchored to `file:line` and says how it was verified: "read, traced callers with rg", "confirmed with
node: <command and output>", or "confirmed by reading test X which asserts Y". A hypothesis is labelled as one. Drop
anything you cannot anchor.

Severity: **high** = wrong behaviour a visitor can hit (broken HDR, a photo that never loads, a dead keyboard path), a
leak, a security or data-loss issue (an upload or prune that could delete the wrong R2 object), a wrong claim an agent
would act on, or a rule break the repo's own gates would block. **medium** = a real defect with a narrow trigger, a
stale or misleading passage, or a cut that removes a meaningful amount of code (roughly 20+ lines, a dependency, a
duplicated section). Report high and medium only. Do not pad. If a unit is clean, say so in one line.

### Output - exactly these sections

1. `## Module summary` - three or four sentences: what the unit does, its size, overall health, what you ran.
2. `## Correctness and rules` - ranked, high first. Each item: `- [severity] file:line - one-sentence defect`, then one
   short paragraph: what happens, the concrete trigger, how you verified it, the shape of the fix. End with a
   `Below the bar:` line listing small items worth fixing in passing, one clause each.
3. `## Cuts` - biggest first, one line each: `<tag> <what to cut>. <replacement>. [file:line]`, then
   `net: -<N> lines possible.`
4. `## Cross-module notes` - anything that belongs to another unit; name its paths.
5. `## Not checked` - what you did not read or could not run.

Plain hyphens only, never en or em dashes. No emoji.

## Module part template

```
## Module part

Unit key: <client-viewer>
Paths in scope: <src/client/viewer> (non-test files only)
Kind: <code | prose>
Report file: <absolute scratchpad path>/reports/<client-viewer>.md
Last audited: <date and ticket from the ledger, or "never">

Extra hunts for this unit:
- <open tickets that touch these files, with their IDs, so the reader can confirm fixed-or-not against the code>
- <anything the orchestrator already suspects, phrased as a question, not a conclusion>

Do not re-report what the tickets above already describe; say "confirmed still open" or "fixed at <file:line>" instead.
```
