import { access, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { ContentError } from '../../src/content/load';
import { ExifParseError, readExifDefaults, type ExifDefaults } from './exif';
import type { PhotoSource } from './scan';

export function sidecarYaml(slug: string, exif: ExifDefaults): string {
  const { date, ...rest } = exif;

  return stringify({
    title: slug,
    date: date ?? new Date().toISOString().slice(0, 10),
    alt: '',
    ...rest,
    draft: false,
  });
}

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
        throw new ContentError(`${source.slug}: cannot read ${file} (${e instanceof Error ? e.message : String(e)})`, {
          cause: e,
        });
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
