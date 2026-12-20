---
name: review
description:
  Review the current changes - commits since origin/main plus uncommitted edits, or only uncommitted edits with --base
  HEAD - against this repo's rules (CLAUDE.md, .claude/rules/, the HDR and URL rules) and quality standards. Use when
  the user asks to review changes, before every commit (the commit review gate requires it, together with
  /ponytail:ponytail-review), or before a push or PR. Takes an optional --base <ref>.
---

# Review changes

Review the change set against this repo's rules and quality standards. Adapted from blit386's `/review`.

## Usage

```text
/review [--base <ref>]
```

`--base <ref>` sets the base the change set is measured from; it defaults to `origin/main`. `--base HEAD` reviews only
uncommitted changes - the form to use before a commit, so already-reviewed commits stay out of it.

## Steps

### 1. Gather changes

The change set is everything between the merge base of `<base>` and both the working tree and the index: commits since
the base, staged and unstaged edits, and untracked files. Compute the merge base once, then collect all three:

```bash
BASE=origin/main # or the --base ref
MB=$(git merge-base "$BASE" HEAD)
git diff "$MB" -- . ':(exclude).idea'
git diff --cached "$MB" -- . ':(exclude).idea'
git ls-files --others --exclude-standard -- . ':(exclude).idea'
```

The `--cached` diff catches a staged edit later reverted in the working tree; the commit would still include it.
`.idea/` is the owner's untracked IDE folder, never in scope. Read every untracked file the last command lists.

`manifest.json` is written only by `pnpm run process`: never review its URLs or hashes, only flag it if the change set
edits it alongside code that suggests a hand edit. List which files changed and what changed.

### 2. Run the automated checks

- `pnpm run preflight` (lint, spell, knip, check, unit tests, the hook tests). Read the output; a failure is a Critical
  Issue unless it is the known placeholder text in an uncommitted photo (VV-570).
- `pnpm run test:e2e` when the change touches `src/`, `public/`, `e2e/`, `astro.config.mjs` or `playwright.config.ts`.
- Changes under `scripts/process/` that alter encoder output: check `PIPELINE_VERSION` was bumped (CLAUDE.md).
- Run in the background when slow, and read the result before reporting.

### 3. Check the change against the rules

Read `CLAUDE.md` and every file in `.claude/rules/` first; they are the rulebook. Then check each changed file for:

- **House rules.** No emoji anywhere. Plain hyphen-minus for breaks and ranges, never en or em dashes. TypeScript
  strict: no `any`, no `!` assertions, `import type` for types. Errors handled, never swallowed; input validated at
  trust boundaries (YAML, EXIF, ICC, environment, HTTP).
- **HDR.** No CSS `filter` on gain-map images. Encoder or encoder-setting changes bump `PIPELINE_VERSION`. Display
  decisions in `docs/spikes/browser.md` are the owner's; do not undo one silently.
- **Content and secrets.** `manifest.json` changes only through `scripts/process/`. `.env` is never read, printed or
  committed. Source photos (`hdr.png`, `sdr.tif`, `sdr.jpg`) are never committed. A new photo has a real `alt`.
- **URLs and hosting.** No trailing slash anywhere (Astro, Workers `html_handling`, RSS, sitemap, links). Pinch-zoom
  stays off; the Lighthouse and axe `meta-viewport` exceptions stay. `public/_headers` and `DEPLOY.md` agree.
- **Remote actions.** Nothing that deploys, uploads to R2, prunes R2 or touches DNS runs without the owner's explicit
  go-ahead; a script or skill change must not make one easier to run by accident.
- **Styling.** Page layout uses Tailwind utilities; grid and viewer state stays plain CSS; no Preflight. Class names the
  code and tests use as hooks (`grid`, `grid-header`, `grid-button`, `viewer-*`, `pending`, `animating`) are kept.
- **Tests.** New non-trivial logic has a test. Existing tests are read-only: every deleted or rewritten line in an
  existing test must be forced by the change.
- **Docs sync.** A behaviour, command or workflow change updates `README.md`, `DEPLOY.md`, `docs/` or the matching skill
  in the same change. Claims are true, not just in sync: every command, path, default and behaviour a changed doc, rule,
  skill or comment states must match the code.
- **Guards and parsers** (hooks, `remote-guard.sh`, the review gate, YAML and metadata readers): list a few hostile
  inputs and check each one is handled, not only the happy path.
- **Accessibility and layout.** Images have `alt`; focus stays visible; no layout shift added (the CLS tests).

### 4. Report

State the change set first: base ref, merge base and file count. Then findings, each anchored to `file:line`.

```md
Change set: origin/main (merge-base abc1234)...working tree - 5 files

### Critical Issues

- [file:line] Description of issue

### Warnings

- [file:line] Description of warning

### Suggestions

- Consider doing X for better Y

## Summary

Overall assessment, ending with one verdict line: `Ready for a commit` only when there is no Critical Issue and no
Warning; otherwise `Not ready: N items to fix` (Suggestions alone do not block).
```

Every Critical Issue and Warning is a stop item: fix it and run this review (and `/ponytail:ponytail-review`) again
before committing - "Fix what the reviews find" in `.claude/rules/commit-review-gate.md`.
