# Commit review gate

Every `git commit` and every `gh pr create` a Claude Code session runs in this repo - main session or subagent - is
refused unless `/review` and `/ponytail:ponytail-review` both saw exactly the content being committed or proposed.
Commands the owner types in their own terminal are not affected. Ported from blit386, where it is BT-815.

## Fix what the reviews find

Running both reviews is not the goal; acting on them is. A finding that should be fixed stops the commit (and the PR)
until it is fixed:

- **Stop items.** In `/review`: every Critical Issue and every Warning. In `/ponytail:ponytail-review`: every "Must fix"
  and every "Should fix".
- **The loop.** Fix them, then run BOTH reviews again on the new content, and repeat until neither reports a stop item.
  Only then commit. An edit that invalidates the earlier reviews is the expected cost of this loop - never a reason to
  commit past a finding.
- **The only exception** is a stop item that cannot be fixed in this session: it needs a tool, account or machine that
  is not available here, or a decision only the owner can make. List each one to the owner with that reason and ask
  before committing - never decide alone to commit past it. A finding you disagree with is not an exception: check it
  against the code, and if it is wrong, say why in the report rather than leaving it silently.
- **Suggestions and "Nice to have"** may be left, but list them as left (in the report and any PR body), not dropped.
- **Not enforced in code.** The gate only snapshots the tree when a review runs; it cannot read what either review
  reported, so this section is a process rule the agent owns.

## How the gate works

- **The script** is `scripts/hooks/review-gate.mjs` (tests: `scripts/hooks/review-gate*.test.mjs`, run by
  `pnpm run test:hooks`), wired in `.claude/settings.json` for three events. When either review runs (a Skill tool call,
  or the slash command typed as a prompt), it snapshots the working tree (tracked and untracked, `.gitignore` honoured)
  as a git tree object and stores its SHA in `.git/review-gate/<review>` - never committed. The latest run of each
  review wins.
- **What passes.** Every tracked path that differs from `HEAD`, in the index or in the working tree, and every untracked
  path `.gitignore` does not exclude, must match both snapshots byte for byte. That covers `commit -a`, pathspec commits
  and a `git add -A` in the same command without parsing them; an untracked file left out of the commit still needs to
  be unchanged since the reviews. Staging after a review is fine; one review can cover several commits that split the
  change. A pull request is measured from the merge base with `origin/<base>` instead, and what `HEAD` already changes
  counts too.
- **What blocks.** Any edit after a review - including the fixes the review asked for - and any unrelated unstaged edit
  made after it. Run both reviews again after your last edit, then commit. The block message names each stale review and
  the paths it did not see. An uncommitted `manifest.json` never blocks: it is exempt (below).
- **What it sees as a commit.** The Bash command is split into simple commands, quotes and heredocs respected; each
  `cd X` and `git -C X` moves the directory the commit is checked in, and wrappers like `rtk`, `rtk proxy`, `env`,
  `time -p` and `VAR=x`, and shell reserved words (`then`, `do`, `!`, `{`), in front are skipped; `/usr/bin/git` counts
  as `git`. Not seen: a commit inside a shell string (`bash -c "git commit"`), one built from `$VAR`, behind a wrapper
  with its own options, a git alias (`git ci`), or after `pushd`. The gate stops an agent that forgot to review; it is
  not a sandbox - never work around it.
- **Reviews count for the checkout they ran in.** Review and commit from a session whose working directory is the
  committing checkout.
- **Generated paths are exempt**: `manifest.json`, which only `pnpm run process` writes, so a commit of only it passes
  unreviewed - while no other tracked path is changed and no untracked file sits outside `.gitignore`. There is no
  env-var bypass.
- **Unresolved directories block.** The gate does not expand globs or variables and does not run the command, so a
  `git commit` or `gh pr create` in a directory it cannot find (`cd bt-842-*`, `cd "$DIR"`, one the same command
  creates) or one that comes from a `$(...)` is refused, reviewed or not. After a `cd "$(...)"` every later one in the
  same command or subshell is refused too, even after a `cd` to a written-out path. Write the path out, or `cd` in a
  separate call.
- **Fail mode.** A missing or stale marker blocks (exit 2). An internal error (git missing, unparsable payload, no
  `HEAD`) allows the command with a `review-gate: internal error` note on stderr, so a gate bug cannot stop all work.
