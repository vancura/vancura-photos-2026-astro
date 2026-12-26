# vancura.photos

Vaclav's photography site: an Astro static site on a Cloudflare Worker (static assets), HDR gain-map JPEGs (and AVIF for
small SDR files) on R2 at `img.vancura.photos`. Live at `https://vancura.photos` since 2026-12-20.

Read before changing things:

- `README.md` - add a photo, process, test, deploy.
- `DEPLOY.md` - Cloudflare, DNS, the deploy and prune steps, checks, rollback, troubleshooting.
- `docs/design.md` - the spec (the authority). `docs/decisions.md` - what was decided and why, including where the build
  overruled the spec. Open items live in Linear, project `vancura.photos` (P-VV-22), team Personal (VV-569 onwards).
- `docs/spikes/pipeline.md` and `docs/spikes/browser.md` - the HDR encoding recipe and the owner's display decisions.

## Commands

```
pnpm run test        # vitest
pnpm run test:e2e    # playwright (runs fixture sites on ports 4397 to 4399)
pnpm run check       # astro check + tsc --noEmit (site, tests, scripts/)
pnpm run lint        # biome, prettier --check, lint-yaml; `pnpm run format` fixes
pnpm run preflight   # lint, spell, knip, check, test, test:hooks, all at once (pre-push runs it)
pnpm run build
pnpm run process --no-upload   # safe: renders into .out/, touches nothing remote
```

## Actions that need the owner's explicit go-ahead every time

- `pnpm run process` without `--no-upload` (uploads to R2 and rewrites `manifest.json`).
- `pnpm run deploy`, `wrangler deploy` (without `--dry-run`), `wrangler rollback`, anything that writes to R2 or
  Cloudflare. `deploy` deletes R2 objects the manifest does not reference.
- DNS, Cloudflare dashboard settings, Search Console.
- `git commit`, `git push`. Work is on `main`, pushed to github.com/vancura/vancura-photos-2026-astro.

`.claude/hooks/remote-guard.sh` (wired in `.claude/settings.json`) forces a permission prompt for `pnpm run deploy`,
`pnpm run process` without `--no-upload`, `wrangler` deploy (without `--dry-run`), rollback, delete, r2, secret and
versions deploy, anything touching `.env` or `.dev.vars` (any recursive `grep` included; plain `rg` skips it), and git
commands that throw work away (`reset --hard`, `clean`, `checkout --` or `-f` or `.`, `switch -f`, `restore`, `rm -f`,
`stash drop` or `clear`, `branch -D`, and pushes that force, delete or mirror). A plain `git commit` or `git push` does
not prompt, so the owner's yes in chat is the only gate for them. It is a seatbelt, not permission: still ask in chat
first.

Every Claude `git commit` and `gh pr create` is refused unless `/review` and `/ponytail:ponytail-review` both saw the
exact content: run both after the last edit, fix what they find, then commit. See `.claude/rules/commit-review-gate.md`.

## Rules that are easy to break here

- Never read, print or commit `.env`. Check its values by shape only (lengths, character classes).
- `manifest.json` is written only by `scripts/process/`. Never edit image URLs in it by hand.
- Source photos (`hdr.png`, `sdr.tif`, `sdr.jpg`) are gitignored and never uploaded; `photo.yaml` is committed.
- Pinch-zoom is off on every page on purpose; do not "fix" the Lighthouse meta-viewport failure or the disabled axe
  `meta-viewport` rule.
- No CSS `filter` on gain-map images (breaks HDR); see `docs/spikes/browser.md`.
- Styling is Tailwind utilities for page layout, the info panels (`PANEL_CLASS` in `panels.ts`) and the viewer's
  elements, plus plain CSS for the grid and page state, with no Preflight; plain CSS wins over a utility on the same
  property. See `docs/decisions.md`, "Styling".
- URLs have no trailing slash anywhere (Astro, Workers `html_handling`, RSS, sitemap).
- Changing the render code in `scripts/process/` so that its output changes means bumping `PIPELINE_VERSION`, which
  re-renders every photo on the next `process`. A changed setting, sharp version or encoder does that by itself
  (`renderKey` in `manifest.ts`); add a new output-affecting constant to `renderKey`.
- The owner's home router may serve stale DNS for this domain; verify live behaviour against Cloudflare (`--resolve`
  with an IP from `dig @aurora.ns.cloudflare.com`), see `DEPLOY.md`.
- Docs are part of the change: a behaviour, command or workflow change updates `README.md`, `DEPLOY.md` or `docs/` in
  the same change, not later.
- Search with ripgrep, never `grep`: `rtk rg <pattern> <path>`, or plain `rg` where RTK is missing. Not `rtk grep`,
  which can run the system `grep`. `rg` skips the gitignored `.env`; a recursive `grep` can read it.
- A Claude edit is formatted and linted by `.claude/hooks/format-file.sh` (unused code only by `pnpm run lint`); a real
  word cspell rejects goes into `cspell.json`.
- Indent with 4 spaces; JSON, YAML and Markdown use 2. `pnpm run format` does not format shell scripts, so indent those
  by hand.
- Owner rules: pnpm only; TypeScript strict, no `any`, no `!`, `import type`; never swallow errors; no emoji; plain
  hyphen-minus only, never en or em dashes; existing tests are read-only except lines a change forces.

Skills in `.claude/skills/`: `add-photo` publishes a photo end to end; `review` checks a change against these rules;
`audit` files a read-only, unit-by-unit audit as Linear tickets; `audit-fix` works through an audit umbrella.
