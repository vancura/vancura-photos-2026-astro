import { access, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { ContentError } from '../../src/content/load';
import { type ExifDefaults, ExifParseError, localDay, readExifDefaults } from './exif';
import type { PhotoSource } from './scan';

/**
 * The text of a new photo.yaml: the slug as the title, today as `published`, an empty alt to fill in, and whatever EXIF
 * gave. Without an EXIF date there is no `date`: a made-up one would show on the site as the day taken.
 */
export function sidecarYaml(slug: string, exif: ExifDefaults): string {
    const { date, ...rest } = exif;

    // Single quotes match Prettier, so a new file passes `pnpm run lint` as written.
    return stringify(
        {
            title: slug,
            ...(date && { date }),
            published: localDay(new Date()),
            alt: '',
            ...rest,
            draft: false,
        },
        { singleQuote: true },
    );
}

/**
 * Creates photo.yaml for a photo that has none; an existing one is never touched. EXIF comes from the SDR file, or from
 * the HDR file if that has none. Missing or damaged EXIF only warns.
 */
export async function ensureSidecar(source: PhotoSource): Promise<'created' | 'kept'> {
    const path = join(source.dir, 'photo.yaml');

    try {
        await access(path);
        return 'kept';
    } catch {
        // missing: fall through and create it
    }

    let exif: ExifDefaults = {};

    const files = source.kind === 'hdr' ? [source.sdr, source.hdr] : [source.sdr];

    for (const file of files) {
        try {
            exif = await readExifDefaults(file);
        } catch (e) {
            if (!(e instanceof ExifParseError)) {
                throw new ContentError(
                    `${source.slug}: cannot read ${file} (${e instanceof Error ? e.message : String(e)})`,
                    {
                        cause: e,
                    },
                );
            }

            console.warn(`${source.slug}: unparseable EXIF in ${file}, using defaults (${e.message})`);

            continue;
        }

        if (Object.keys(exif).length) {
            break;
        }
    }

    if (!Object.keys(exif).length) {
        console.warn(`${source.slug}: no EXIF found in ${files.join(', ')}, sidecar has default values`);
    }

    await writeFile(path, sidecarYaml(source.slug, exif), { flag: 'wx' });

    return 'created';
}
