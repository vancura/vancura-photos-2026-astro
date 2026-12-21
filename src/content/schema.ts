import { z } from 'zod';

export const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const unit = z.number().min(0).max(1);

export const PhotoMetaSchema = z
  .object({
    title: z.string().min(1),
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .refine((v) => {
        const d = new Date(`${v}T00:00:00Z`);
        return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
      }, 'not a real calendar date'),
    alt: z.string(),
    blurb: z.string().optional(),
    focus: z.tuple([unit, unit]).default([0.5, 0.5]),
    camera: z.string().optional(),
    lens: z.string().optional(),
    shutter: z.preprocess((v) => (typeof v === 'number' ? String(v) : v), z.string()).optional(),
    aperture: z.number().positive().optional(),
    iso: z.number().int().positive().optional(),
    exposure_comp: z.number().optional(),
    draft: z.boolean().default(false),
  })
  .strict();
export type PhotoMeta = z.infer<typeof PhotoMetaSchema>;

export const ManifestEntrySchema = z.object({
  slug: z.string(),
  width: z.number(),
  height: z.number(),
  hdr: z.boolean(),
  thumbhash: z.string(),
  sources: z.array(z.object({ w: z.number(), url: z.string() })),
  og: z.string(),
  inputHash: z.string(),
});
export type ManifestEntry = z.infer<typeof ManifestEntrySchema>;

export const ManifestSchema = z.object({ version: z.literal(1), photos: z.array(ManifestEntrySchema) });
export type Manifest = z.infer<typeof ManifestSchema>;

export const AlbumSchema = z.object({
  slug: z.string(),
  title: z.string(),
  cover: z.string(),
  photos: z.array(z.string()),
});

export const AlbumsSchema = z.array(AlbumSchema);
export type Album = z.infer<typeof AlbumSchema>;
