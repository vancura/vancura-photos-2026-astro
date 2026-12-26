---
name: add-photo
description:
  Publish a new or changed photo on vancura.photos - check the Lightroom exports, create and fill photo.yaml, render and
  upload to R2, deploy, and verify the live site. Use when the owner says they added, exported, replaced, retitled or
  drafted a photo, or asks to publish or update photos.
---

# Add or update a photo

Follow `README.md` ("Add a photo") and `DEPLOY.md`. Steps 4, 6 and 7 change remote or committed state: ask the owner
before each one, every time, naming what will happen.

1. **Check the folder.** `photos/<slug>/` with a slug of lowercase letters, digits and hyphens (it becomes the URL). It
   holds `hdr.png` (16-bit, Display P3, PQ) and `sdr.tif`, or only `sdr.tif` / `sdr.jpg` for an SDR-only photo. If the
   owner dropped files elsewhere, copy them in under those exact names; never move or delete their originals.
2. **Render locally.** `pnpm run process --no-upload`. A new photo gets `photo.yaml` with EXIF defaults and an empty
   `alt`. Errors name the slug: a non-P3 SDR export or a non-PQ HDR export means re-exporting from Lightroom, not
   converting.
3. **Content.** `title` and `alt` are required (alt describes the photo for screen readers, one sentence). `blurb`
   (Markdown links work; no bold or italic, the site has no such fonts), `location` (such as `Berlin`) and `date`
   (`YYYY-MM-DD`, the day taken) are optional. So is `published`, the day it goes online, which the RSS feed sorts by:
   it is filled in with the day `photo.yaml` was created, so correct it if the upload is on a later day. `draft: true`
   keeps a photo off the site. Ask the owner for the words; do not invent titles or alt text for their photos.
4. **Upload (ask first).** `pnpm run process`. It refuses empty `alt`. It renders only photos whose inputs changed,
   uploads to R2, and updates `manifest.json`. It never deletes.
5. **Check.** Confirm every URL in `manifest.json` answers 200 (the curl loop in `DEPLOY.md`; `pnpm run check` does not
   validate the manifest).
6. **Commit (ask first).** `photos/<slug>/photo.yaml` and `manifest.json` only, with the owner's yes; propose the
   message `feat(photos): add <slug>` (or `update`). The commit review gate applies: run `/review --base HEAD` and
   `/ponytail:ponytail-review` first. The deploy uses the working-tree `manifest.json`, committed or not, so committing
   first is what keeps the live site and `main` in step.
7. **Deploy (ask first, separately from the commit).** `pnpm run deploy`. After the Worker is live it prunes R2 objects
   the manifest no longer references and prints them; read that list and report it.
8. **Verify live** with the `DEPLOY.md` check loop (pinned to a Cloudflare IP), open the new photo page, and ask the
   owner to look at it on an HDR display.

Removing a photo: set `draft: true`, then steps 4-8. Its files leave R2 at the next deploy's prune step.
