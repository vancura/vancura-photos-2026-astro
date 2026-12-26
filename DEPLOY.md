# Deploying vancura.photos

How the site is hosted, how a deploy works, how to check it and how to fix the problems already met once. The day-to-day
steps (add a photo, process, deploy) are in `README.md`.

## What runs where

| Part                                         | Where                                                  | Notes                                                                     |
| -------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------- |
| Site (HTML, CSS, JS, RSS, sitemap, favicons) | Cloudflare Worker `vancura-photos`, static assets only | `wrangler.jsonc`, built from `dist/`                                      |
| Live address                                 | `https://vancura.photos`                               | Worker custom domain, attached in the dashboard (not in `wrangler.jsonc`) |
| Preview address                              | `https://vancura-photos.cloudflare-027.workers.dev`    | Same Worker; `workers_dev` is on                                          |
| Photos                                       | R2 bucket `vancura-photos`                             | Served at `https://img.vancura.photos` (R2 custom domain)                 |
| Fonts                                        | `https://fonts.vancura.dev`                            | Repo `vancura/fonts-vancura-dev`; if down, local fallback fonts show      |
| Analytics                                    | Plausible, site `vancura.photos`                       | Script in `src/layouts/Base.astro`; goals below                           |
| Old site                                     | Framer                                                 | Retired 2026-12-20; domain removed from the Framer project                |
| DNS                                          | Cloudflare (`aurora` / `jake` name servers)            | Moved from Vercel DNS before 2026-12-20                                   |
| Mail                                         | Fastmail                                               | MX, DKIM and SPF records, see below                                       |

The Cloudflare account is `vancura`. `wrangler login` (once per machine) authorizes deploys; `.env` holds the R2 API
token used by `pnpm run process` and the prune step.

## R2 setup (done once)

1. Bucket `vancura-photos`, location automatic.
2. Bucket > Settings > Custom Domains: `img.vancura.photos` (Active). The public `r2.dev` URL stays off.
3. R2 > Manage API tokens: "Object Read & Write", scoped to the bucket `vancura-photos` only.
4. `.env` (copy `.env.example`, never commit it):
   - `R2_ACCOUNT_ID` - the 32-character account ID from the R2 overview page (lowercase hex). Not a token.
   - `R2_ACCESS_KEY_ID` (32 hex characters), `R2_SECRET_ACCESS_KEY` (64 hex characters).
   - `R2_BUCKET=vancura-photos`

5. CORS, so that the viewer can show how far a photo's download is. Without it photos still load, but there is no
   progress ring and the browser console shows an error for each one. Save this as `cors.json`:

   ```json
   { "rules": [{ "allowed": { "origins": ["*"], "methods": ["GET"] } }] }
   ```

   Then run `pnpm exec wrangler r2 bucket cors set vancura-photos --file cors.json` and purge the cache of
   `img.vancura.photos` (Caching > Configuration > Custom Purge > Hostname), as cached files keep their old headers.
   Check: `curl -s -o /dev/null -D - -H 'Origin: https://vancura.photos' <image URL>` shows
   `access-control-allow-origin: *`. Not with `curl -I`: that sends a HEAD request, which the rule does not cover.

Images are uploaded with `Content-Type: image/jpeg` (`image/avif` for `.avif`) and
`Cache-Control: public, max-age=31536000, immutable`. File names carry a content hash, so a changed photo always gets a
new name.

The bucket belongs to the pipeline: the prune step deletes every object `manifest.json` does not reference. Never put
files in it by hand.

## DNS records (zone vancura.photos)

| Name                     | Type                 | Content                                                                  | Proxy                                                 |
| ------------------------ | -------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------- |
| `vancura.photos`         | Worker custom domain | `vancura-photos`                                                         | Proxied (managed by Workers)                          |
| `www`                    | AAAA                 | `100::`                                                                  | Proxied (only exists so the redirect rule can answer) |
| `img`                    | R2 custom domain     | `vancura-photos`                                                         | Proxied (managed by R2)                               |
| `vancura.photos`, `*`    | MX                   | `in1-smtp.messagingengine.com` (10), `in2-smtp.messagingengine.com` (20) | DNS only                                              |
| `fm1/fm2/fm3._domainkey` | CNAME                | `fmN.vancura.photos.dkim.fmhosted.com`                                   | DNS only                                              |
| `vancura.photos`         | TXT                  | `v=spf1 include:spf.messagingengine.com ?all`                            | DNS only                                              |
| `_dmarc`                 | TXT                  | `v=DMARC1; p=none; ...`                                                  | DNS only                                              |
| `vancura.photos`         | CAA                  | `letsencrypt.org`, `pki.goog`, `sectigo.com`                             | DNS only                                              |

Cloudflare adds the CAA entries its own certificate authorities need automatically, so the dashboard warnings on the CAA
rows are informational. The `_domainconnect` Vercel leftover has been deleted.

Zone settings:

- Rules > Redirect Rule "Redirect from WWW to root": 301 to `https://vancura.photos/...`, path and query kept.
- SSL/TLS > Edge Certificates > Always Use HTTPS: on.

## How a deploy works

`pnpm run deploy` runs four steps, each only if the one before succeeded:

1. `prune.ts --check-env` - refuses to go on when `SITE_CONTENT_DIR` or `SITE_OUT_DIR` is set in the shell (they point
   the build and the prune at test content). Unset them. The prune script makes the same check.
2. `astro build` - the static site into `dist/`, with image URLs taken from `manifest.json` in the working tree.
3. `wrangler deploy` - uploads `dist/` to the Worker. Hashed assets that did not change are skipped.
4. `scripts/process/prune.ts` - lists the bucket and deletes every object the manifest does not reference (old renders,
   drafted photos, leftovers of failed runs), printing each name. It refuses to run if the manifest is unreadable or
   lists no published photos.

`pnpm run process` only adds files to R2. That is why the live site keeps working between a `process` run and the
deploy: the old images are still there until step 4.

A changed render setting, sharp version, encoder or `PIPELINE_VERSION` makes the next `process` render and upload every
photo again. The re-render key itself changed in December 2026 (VV-590), so the first `process` after that does it once
for both photos; the image bytes should stay the same, so the file names and R2 objects stay too.

Worker settings that matter (`wrangler.jsonc`):

- `assets.html_handling: "drop-trailing-slash"` - pages answer at `/photos/clean-sky`, and `/photos/clean-sky/`
  redirects there. The default (`auto-trailing-slash`) redirected every canonical URL with a 307.
- `assets.not_found_handling: "404-page"` - unknown paths get `404.html` with status 404.
- `public/_headers` - security headers on every response (HSTS, nosniff, referrer and permissions policies, a CSP that
  forbids framing, plugins and base-URL changes and upgrades insecure requests), and `/_astro/*` cached for a year
  (immutable).
- `public/robots.txt` - points crawlers at the sitemap. Cloudflare's managed robots.txt (AI-crawler blocks and content
  signals) is served in front of it. In the dashboard (Security > Settings > AI Crawler and Agent access policies), keep
  Training on Disallow, never Block: Block also returns 403 to Googlebot and Bingbot, on every page (found 2026-12-26,
  when Search Console could not read the sitemap). A request that only uses Googlebot's name still gets a 200, so look
  for real blocks in Security > Analytics > Events.
- `public/_redirects` - the old Framer pages `/berlin` and `/shining-people` (with or without a trailing slash) go to
  `/photos` with a 301, and the removed `/contact` page goes to `https://vancura.dev`.

`wrangler deploy` keeps the custom domain that was attached in the dashboard. To make the config the source of truth
instead, add `"routes": [{ "pattern": "vancura.photos", "custom_domain": true }]` to `wrangler.jsonc`.

## Analytics (Plausible)

The script counts every page and every photo seen, including photos reached with the arrow keys or a swipe. Goals show
up only after they are added once in Plausible, under Site settings, Goals. Custom event names must match exactly:

| Goal                   | Type         | Sent by                                                   |
| ---------------------- | ------------ | --------------------------------------------------------- |
| `404`                  | Custom event | The 404 page; Top Pages, filtered by it, shows dead links |
| `Outbound Link: Click` | Custom event | Plausible's script: vancura.dev and links in blurbs       |
| `/photos/*`            | Pageview     | No code; any single photo                                 |

Localhost is ignored. The preview address is not: its visits count too, unless Plausible's Shields allow only the
hostname `vancura.photos`. To leave out your own visits, run `localStorage.plausible_ignore = 'true'` in the browser
console on the site, once per browser.

## Check a deploy

From outside the home network (the router caches DNS answers, see Troubleshooting), or by pinning the address to a
Cloudflare IP with `--resolve`:

```bash
IP=$(dig +short vancura.photos @aurora.ns.cloudflare.com | head -1)
for p in / /photos /photos/clean-sky /photos/clean-sky/ /berlin /rss.xml /sitemap-index.xml /favicon.ico /nope; do
  printf "%s %s\n" "$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' --resolve vancura.photos:443:$IP "https://vancura.photos$p")" "$p"
done
```

Expected: 200 for pages, feeds and the favicon; 307 from the slash variant to the no-slash URL; 301 from `/berlin` to
`/photos`; 404 for `/nope`. Every image in `manifest.json` should answer 200:

```bash
IMG=$(dig +short img.vancura.photos @aurora.ns.cloudflare.com | head -1)
for u in $(jq -r '.photos[] | (.sources[].url, (.thumbs // [])[].url, (.feed // empty), .og)' manifest.json); do curl -s -o /dev/null -w "%{http_code} $u\n" --resolve img.vancura.photos:443:$IMG "$u"; done
```

Lighthouse (mobile, performance only):

```bash
pnpm dlx lighthouse https://vancura.photos/photos --form-factor=mobile --only-categories=performance
```

Baseline on 2026-12-20 with two photos: `/` 100 (LCP 0.8 s), photo page 100 (LCP 0.8 s), `/photos` 97 (simulated LCP 2.6
s), CLS 0 everywhere. The meta-viewport audit fails on purpose: pinch-zoom is off on every page (owner decision,
`docs/spikes/browser.md`).

## Roll back

Prefer fixing forward: `git revert` the bad commit, then `pnpm run process` and `pnpm run deploy`. That keeps
`manifest.json`, R2 and the Worker in step.

`pnpm run process` (without `--no-upload`) lists the bucket and renders and uploads again any unchanged photo whose
files are missing from R2, so after a revert the files prune deleted come back from the sources. That check lives in the
checked-out code (commit 226fa49, VV-590): a revert that goes back past it loses it. The re-render key covers the sharp
version, the encoder and the render constants, so `PIPELINE_VERSION` only needs a bump after a change to the render code
itself. Never edit `manifest.json` by hand; only `scripts/process/` writes it.

`pnpm exec wrangler rollback` returns the Worker to the previous version instantly, but it brings back old HTML, which
works only while the images that HTML names are still in R2. After a deploy that pruned images it points at deleted
files, and nothing in the rollback restores them. Use it only when the newer deploy deleted nothing the older version
needs; otherwise fix forward.

## Troubleshooting

**Images 404 in one browser, fine elsewhere.** Before Cloudflare, Vercel managed the DNS with a wildcard record pointing
at Vercel. A resolver that still caches that answer sends `img.vancura.photos` to Vercel, which answers `404` with
`x-vercel-error: DEPLOYMENT_NOT_FOUND`. Cloudflare's own name server has the right answer
(`dig img.vancura.photos @aurora.ns.cloudflare.com`). Fix locally: restart the router, then clear Chrome's host cache at
`chrome://net-internals/#dns`. Visitors are not affected.

**vancura.photos does not resolve, or Cloudflare error 1016 / HTTP 530.** The apex record is missing. This happened
once, after the move from Vercel DNS: the Framer A records did not come across. Check with
`dig vancura.photos @aurora.ns.cloudflare.com`; the Worker custom domain must be attached.

**A photo page shows "This photo could not be loaded".** The image URL failed (404 or network). Check the URL from
`manifest.json` with curl. If R2 lacks it, run `pnpm run process` and deploy.

**Upload fails on a checksum or signature error.** Recent `@aws-sdk/client-s3` versions send checksums R2 may reject.
Add `requestChecksumCalculation: 'WHEN_REQUIRED'` and `responseChecksumValidation: 'WHEN_REQUIRED'` to the `S3Client` in
`scripts/process/upload.ts`. Not needed as of 2026-12-20.

**`pnpm run deploy` fails after "Deployed" with missing environment variables.** The site is live; only the prune step
failed. Fill `.env` and run the prune step alone: `pnpm exec tsx --env-file-if-exists=.env scripts/process/prune.ts`.
