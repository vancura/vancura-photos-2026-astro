---
name: audit-fix
description:
  Work through the sub-tickets of an audit umbrella (filed by /audit) one at a time as a manager of subagents - one
  implementer per ticket committing on main after /review and /ponytail:ponytail-review, the manager verifying each
  report, pushing only at checkpoints the owner approves, then marking Linear Done and collecting manual checks and
  follow-ups. Use when the user asks to "work the audit", "fix the audit tickets" or "run the VV-xxx umbrella". Takes
  the umbrella issue ID.
---

# Work an audit umbrella

`/audit` files the tickets; this skill lands them. The main thread is a manager: it never edits code. Each sub-ticket
gets one fresh implementer subagent that reads `brief.md` (next to this file) and the ticket and commits its fix. The
manager sequences tickets, approves plans, checks every report against the code and Linear, and carries notes from one
ticket to the next. Ported from blit386's `/audit-fix`, cut down for a one-person repo that works on `main`.

## Fixed rules

- **Sequential, on `main`, in this checkout.** One ticket at a time; no branches, no worktrees (never
  `git worktree add`, `EnterWorktree` or `isolation: "worktree"`): the review gate keeps its markers per checkout. The
  implementer in flight owns the checkout; the manager touches no files while it runs.
- **What the owner authorizes, and when.** Step 0 asks once for local commits of this run's tickets. Pushing needs the
  owner's yes at each checkpoint (Step 3), never asked by an implementer. Deploying, `pnpm run process` without
  `--no-upload`, R2, DNS and Cloudflare are never part of a run: a ticket that needs one ends with that step listed for
  the owner.
- **Model and effort** come from the ticket's `Model/effort/plan-mode:` line ("medium-high" means `high`). Implementers
  run on `model: "opus"` unless the ticket names another.
- **Reviews before every commit**: `/review --base HEAD` and `/ponytail:ponytail-review`, docs and one-liners included,
  fixed and re-run until no stop item is left (`.claude/rules/commit-review-gate.md`). A commit of `manifest.json` alone
  is exempt only while no other file is changed or untracked.
- **Memory**: only the manager writes project memory. Implementers list "memory candidates" in their report.
- **Stop and tell the owner** only when something is off: an owner decision, a rule that would have to break, a
  checkpoint (Step 3).

## Step 0 - set up the run

1. Read the umbrella and its comments (`get_issue`, `list_comments`), then its children (`list_issues` with `parentId`).
   Take only children that are not Done or Canceled; Backlog children only if the owner says so. For each, `get_issue`
   with `fields: ["status", "relations"]` and record `blockedBy`. A child is ready only when every blocker is Done or
   Canceled.
2. For each ready child, check whether the fix is already on `main` (grep the named files and symbols, `git log` on the
   paths). Close a stale one by hand with the SHA as evidence rather than re-implementing it. With more than about six
   children, give this sweep to one read-only Opus subagent instead of reading every ticket here.
3. Propose an order: blockers first, then tickets that change shared code (`src/lib`, `src/content`) before the ones
   that use it, docs and agent-file tickets last. Ask the owner once, with AskUserQuestion: the order, Backlog children,
   the go-ahead for local commits of these tickets, and checkpoints (default: a push checkpoint after the first two
   tickets, then one at the end).
4. Keep `<SCRATCHPAD>/<UMBRELLA>-ledger.md` current for the whole run: order, owner decisions, per-ticket outcome
   (commit SHAs, review rounds, behaviour changes), manual checks owed, out-of-scope findings with `file:line`, lessons.
   Copy `brief.md` to `<SCRATCHPAD>/implementer-brief.md` with `<SCRATCHPAD>` and `<UMBRELLA>` filled in; harden the
   copy when a ticket teaches something.

## Step 1 - per ticket

Re-read the ticket (`get_issue`, `fields: ["status", "relations", "title"]`); a blocker added since Step 0 counts.
Confirm `git status --short` shows nothing but the files that are dirty on purpose (`manifest.json`, uncommitted photos)
and note `git rev-parse HEAD`.

Dispatch with `Agent` (`subagent_type: "general-purpose"`, `run_in_background: true`, the ticket's model and effort).
The prompt is short; the brief carries the rules:

- ticket ID and title, umbrella ID, repo path, `HEAD` SHA, the files dirty on purpose (never stage them);
- "Read your binding brief first, in full": the scratchpad brief path;
- the exact `Co-Authored-By` trailer for its commits;
- cross-ticket context: what earlier tickets changed that this one builds on, what a later ticket owns (stay out), known
  out-of-scope items not to fix.

**Plan mode** (when the ticket's line says plan): dispatch phase 1 as plan only, no edits, written to
`<SCRATCHPAD>/VV-xxx-plan.md` with numbered open decisions and a recommendation each. Read the plan behind any decision
that could lose data (R2 objects, `manifest.json`, owner-written `photo.yaml`) or change what a visitor sees, then
approve or adjust with `SendMessage` to the same agent.

**Rulings the manager makes without the owner**: a ticket claim that is false on `main` is skipped and said so in the
report; when it was the whole ticket, the implementer commits nothing and reports back, and the manager asks the owner
whether to cancel it. Spec edits a listed cut forces are allowed at roughly three spec lines per source line removed,
never flipping an assertion's expected behaviour.

## Step 2 - after each report

Never tell the owner a ticket is done from the report alone.

1. **Commits**: `git log --oneline <start SHA>..HEAD` matches the report; nothing dirty on purpose got staged; no
   `git commit` ran inside `bash -c` or `sh -c` (that would skip the review gate). The last review pair before each
   commit reported no stop item, or the report lists each one left with the reason.
2. **No leftover servers**: the report names any port it used; `lsof -nP -iTCP:<port> -sTCP:LISTEN` must print nothing.
   Stop only that port's PID, never one the owner started.
3. **Look at the diff** for anything the report does not explain (a deleted file, a changed fixture, a skipped finding).
4. **Security findings.** When an automated security review reports findings on a landed commit, send them to the
   implementer. For the agent hooks (seatbelts, not sandboxes) stop after two rounds and record the remaining gaps in
   the ledger.
5. **Update the ledger**, harden the brief if the implementer hit friction the next one would too, then dispatch the
   next ticket. Tell the owner in a few lines: what landed, what they will notice, new manual checks.

## Step 3 - checkpoints: push, CI, Linear

At each checkpoint the owner chose in Step 0, and at the end:

1. Show the owner the commits since the last push (`git log --oneline origin/main..HEAD`) and ask for the push. Only on
   their yes: `rtk git push -q origin main && rtk git log --oneline origin/main -1`. The pre-push hook runs the full
   preflight.
2. Watch the CI run on the pushed commit: `gh run list --branch main --limit 1`, then `gh run watch <id> --exit-status`
   with `run_in_background: true`. A run still in progress is not green. If it is red, dispatch nothing else: a fresh
   implementer fixes it in a follow-up commit, and the owner hears about it.
3. Mark each ticket in the pushed range Done (`save_issue` with `state: "Done"`) and add a comment naming its commit
   SHAs. A ticket is Done only once its commits are on `origin/main`.

## Step 4 - post-hoc review (remedy)

When the review rule was broken, or after a large ticket: spawn one read-only Opus reviewer per ticket with this brief:
"Review `git diff <first>^ <last>` (the ticket's commits) with the `review` skill (substitute that diff for its step 1)
and `ponytail:ponytail-review`, verify every finding against current `main`, drop what is already fixed or predates the
change, reply in 400 words or fewer with findings most severe first, each with current `file:line`, the fix and how you
verified it." Then one implementer fixes all findings in one follow-up commit.

## Step 5 - end of run

1. Confirm every dispatched child is Done. List Canceled children and Backlog children left out separately.
2. Give the owner the manual checks owed (HDR in a real browser, anything needing deploy or process), grouped by ticket.
3. List the out-of-scope findings and ask before filing them with the `linear-issue` skill.
4. Report the lessons that should change `brief.md` or this file, and offer to land them.
