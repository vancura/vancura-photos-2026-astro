import { z } from 'zod';

/** A photo folder name, which is also its URL: lowercase letters and digits, in words joined by single hyphens. */
export const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** A fraction from 0 to 1. */
const unit = z.number().min(0).max(1);

/** An optional day, `YYYY-MM-DD`. An empty line means none. */
const day = z.preprocess(
    (v) => v ?? undefined,
    z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .refine((v) => {
            const d = new Date(`${v}T00:00:00Z`);
            return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
        }, 'not a real calendar date')
        .optional(),
);

/** One photos/<slug>/photo.yaml. Strict: an unknown key (a typo) is an error. */
export const PhotoMetaSchema = z
    .object({
        title: z.string().min(1),

        /** Where the photo was taken, as shown before the date. An empty line means none. */
        location: z.preprocess((v) => v ?? undefined, z.string().optional()),

        /** Day the photo was taken; also the sort order of the site. */
        date: day,

        /** Day the photo went online, for the RSS feed only, which uses `date` without it. */
        published: day,

        /** Description for screen readers. May be empty in a draft only; loadSite checks that. */
        alt: z.string(),

        /** Optional text shown with the photo; inline Markdown. An empty `blurb:` line reads as null and means none. */
        blurb: z.preprocess((v) => v ?? undefined, z.string().optional()),

        /** The point to keep when the photo is cropped, as [x, y] fractions; `[0.5, 0.5]` is the centre. */
        focus: z.tuple([unit, unit]).default([0.5, 0.5]),
        camera: z.string().optional(),
        lens: z.string().optional(),

        /** In millimetres, as set on the lens (not the 35 mm equivalent). */
        focal_length: z.number().positive().optional(),

        /** Seconds, written as `1/250` or `2`. YAML reads a bare `2` as a number, so it is turned back into text. */
        shutter: z.preprocess((v) => (typeof v === 'number' ? String(v) : v), z.string()).optional(),

        /** The f-number, such as `8` for f/8. */
        aperture: z.number().positive().optional(),

        iso: z.number().int().positive().optional(),

        /** Exposure compensation in EV, such as `-0.7`. */
        exposure_comp: z.number().optional(),

        /** Black text without a shadow in the panels at the top (site header, title), for a photo that is bright there. */
        top_panel_black: z.boolean().default(false),

        /** The same for the panels at the bottom (blurb, camera). */
        bottom_panel_black: z.boolean().default(false),

        /** A draft is neither rendered nor published. */
        draft: z.boolean().default(false),

        glass: z.url().optional(),
    })
    .strict();

/** The contents of one photo.yaml, checked and with the defaults filled in. */
export type PhotoMeta = z.infer<typeof PhotoMetaSchema>;

/** One photo in manifest.json, written by scripts/process. */
export const ManifestEntrySchema = z.object({
    slug: z.string(),

    /** The source photo's size in pixels, before any resizing. */
    width: z.number(),
    height: z.number(),

    /** True when the files carry a gain map, i.e. the photo had an hdr.png. */
    hdr: z.boolean(),

    /** Tiny blurred preview (base64), shown until the image has loaded. */
    thumbhash: z.string(),

    /** The rendered files (JPEG or AVIF), narrowest first; `w` is the width in pixels. */
    sources: z.array(z.object({ w: z.number(), url: z.string() })),

    /** SDR files for the grid, narrowest first; only on an HDR photo, whose `sources` are all HDR. */
    thumbs: z.array(z.object({ w: z.number(), url: z.string() })).optional(),

    /** URL of the JPEG for the RSS feed; only on an SDR photo, whose `sources` are all AVIF. */
    feed: z.string().optional(),

    /** URL of the 1200x630 image for link previews (Open Graph). */
    og: z.string(),

    /** Fingerprint of everything that went into the render; when it changes, the photo is rendered again. */
    inputHash: z.string(),
});
export type ManifestEntry = z.infer<typeof ManifestEntrySchema>;

/** The whole manifest.json. */
export const ManifestSchema = z.object({ version: z.literal(1), photos: z.array(ManifestEntrySchema) });
export type Manifest = z.infer<typeof ManifestSchema>;

/** One album in albums.yaml; `cover` and `photos` are photo slugs. */
export const AlbumSchema = z.object({
    slug: z.string(),
    title: z.string(),
    cover: z.string(),
    photos: z.array(z.string()),
});

export const AlbumsSchema = z.array(AlbumSchema);
export type Album = z.infer<typeof AlbumSchema>;
