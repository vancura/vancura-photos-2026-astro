import { createHash } from 'node:crypto';

/** The first 8 hex digits of the SHA-256 of the content. */
export const hash8 = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex').slice(0, 8);

/**
 * File name of a rendered image. It contains a hash of the content, so a changed image gets a new URL and every URL can
 * be cached forever.
 */
export const outputName = (slug: string, width: number | 'og', bytes: Buffer, ext: 'jpg' | 'avif' = 'jpg'): string =>
    `${slug}-${width}-${hash8(bytes)}.${ext}`;
