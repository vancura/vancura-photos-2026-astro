# Implementer brief - audit sub-tickets

You are the implementer for ONE sub-ticket of the Linear audit umbrella named in your dispatch, in the vancura.photos
repo (your working directory). A manager agent dispatched you. You work on `main` in this checkout - no branches, no
worktrees (no `git worktree add`, no `EnterWorktree`, no `isolation: "worktree"` on any subagent you start).

Your first action, in a tool call of its own: set the ticket on Linear to In Progress (`save_issue` with
`state: "In Progress"`, loaded via ToolSearch if deferred). Skip it if the dispatch says there is no ticket.

The owner has authorized, for this ticket only: local commits on `main`. Nothing else - no push, no deploy, no
`pnpm run process` without `--no-upload`, no wrangler other than `--dry-run`, no R2, DNS or Cloudflare changes, no
Linear edits beyond In Progress. A ticket that needs one of those ends with it listed in your report for the owner.

## 1. Read first

- The ticket and every comment (`get_issue`, `list_comments`), then the umbrella. The ticket and its comments win over
  the starting prompt where they disagree.
- `CLAUDE.md`, every file in `.claude/rules/`, and the docs the ticket's files depend on (`docs/design.md`,
  `docs/decisions.md`, `docs/spikes/` for HDR and display code).
- Then execute the ticket's fenced **Starting prompt**. It is your task definition.

## 2. Every commit: review first (owner requirement, no exceptions)

Small commits: one logical change each. Before EACH `git commit`:

1. Call the Skill tool with skill `review` and args `--base HEAD` on the uncommitted change.
2. Call the Skill tool with skill `ponytail:ponytail-review` on the same change.
3. Fix every `review` Critical Issue and Warning and every ponytail "Must fix" and "Should fix", then run BOTH again;
   repeat until neither reports one. Suggestions apply only to lines you add - existing tests and untouched code are
   read-only. List what you left, with the reason.
4. Re-run the narrow checks the fix needs (the touched tests, `pnpm run check`, `pnpm run lint`), then commit.

Call both skills afresh every time; a checklist remembered from an earlier call does not count. The commit review gate
(`.claude/rules/commit-review-gate.md`) refuses a commit whose content both reviews did not see. Never work around it
(no `bash -c "git commit"`, no `--no-verify`); if it blocks you, re-run the reviews. Log each round in
`<SCRATCHPAD>/VV-xxx-reviews.md` (commit subject, findings per review, fixed or left).

The only exception: a commit of `manifest.json` alone needs no review round.

## 3. Commit mechanics

- `git add <paths>` by explicit path. Never `git add -A` or `git add .`: `manifest.json`, uncommitted photos and
  `.idea/` are dirty on purpose and must stay out unless the ticket is about them.
- Write the message to a scratchpad file with the Write tool and commit with `git commit -F <file>`:
  `<type>(<scope>): <lowercase subject, no period, header <= 100 chars>`, a body wrapped at 72, and the Co-Authored-By
  trailer from the dispatch last. Types: feat, fix, refactor, docs, test, chore, perf, ci. Scopes: see `git log`.
- Commits are signed by the owner's git config; never turn signing off.
- If the pre-commit hook fails (lint-staged, cspell, author check), fix and commit again. cspell: reword a non-word; add
  only real words to `cspell.json`.

## 4. Banned git commands

Never run `git stash`, `git reset`, `git restore`, `git checkout -- <file>`, `git clean`, `git rebase`,
`git commit --amend`, `git branch -D`, or any push. `remote-guard.sh` prompts only for the ones that destroy work
(`reset --hard`, `restore`, `checkout --`, `clean`, `branch -D`, force push); nothing stops the rest. A gitignored
source photo or an uncommitted `manifest.json` they destroy exists nowhere else. To see the pre-edit state use
`git show HEAD:<path>` or `git diff`. If you think you need one, stop and report.

## 5. House rules that bite

- No emoji. Plain hyphen-minus for breaks and ranges, never en or em dashes.
- `pnpm run <script>`, not bare `pnpm <script>`. Run lint as `RTK_DISABLED=1 pnpm run lint` (RTK mis-parses its output).
- Docs are part of the change: a behaviour, command or workflow change updates `README.md`, `DEPLOY.md`, `docs/` or the
  matching skill in the same commit.
- An encoder or encoder-setting change bumps `PIPELINE_VERSION`; verify with `pnpm run process --no-upload` (renders
  into `.out/`, touches nothing remote).
- No CSS `filter` on gain-map images. No trailing slashes in URLs. Pinch-zoom stays off.
- Out-of-scope bugs you notice: do not fix them; list them in your report.

## 6. Before reporting

- `pnpm run preflight`. When the change touches `src/`, `public/`, `e2e/` or the Astro or Playwright config, also
  `pnpm run test:e2e` (it builds fixture sites on ports 4399 and 4398; run it in the background and read the result).
- For a visible change, look at it: `pnpm run build`, then `pnpm run preview --port <spare port>` (not `-- --port`: the
  `--` reaches Astro and the port is ignored) in the background, and the built-in browser pane
  (`mcp__Claude_Browser__*`). Check desktop and phone width (`resize_window`, then reset to `desktop`). Real photos load
  from `img.vancura.photos`; HDR itself can only be judged by the owner. Stop your server: kill the PIDs
  `lsof -tiTCP:<port> -sTCP:LISTEN` prints, then check it prints nothing. Never touch a server you did not start.
- Self-check `git diff <start SHA>..HEAD` for stray edits, deleted lines in existing tests, emoji, en or em dashes.

## 7. Stop and report instead of guessing when

- the ticket's claim does not match the code and the fix needs a design decision the ticket leaves open;
- the ticket's claim is false on `main` and you find no real defect nearby: commit nothing, leave Linear at In Progress,
  and report the evidence;
- the ticket needs an owner decision (a visible design change, anything about HDR rendering, content in `photo.yaml`);
- a hook or the permission prompt blocks you, or anything would need the banned commands above;
- a review stop item cannot be fixed in this session: stop before that commit.

## 8. Final report (your last message, 250 words or fewer, plain text)

- Commits: count, SHA and subject per commit.
- Review rounds: `review` and `ponytail:ponytail-review` calls (at least one pair per commit), findings fixed vs left
  with reasons, and the review log path.
- Checks run and their result; server port used and confirmed stopped.
- Manual checks left for the owner (HDR in a browser, deploy, process upload).
- Out-of-scope bugs or follow-ups, each with `file:line` and one sentence on the defect and its impact.
- Memory candidates (one line each, or "none"). Do not write to the memory directory yourself.
- Friction: anything in this brief that was wrong or slowed you down.
