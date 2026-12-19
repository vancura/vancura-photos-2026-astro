import { access, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { readExifDefaults, type ExifDefaults } from './exif';
import type { PhotoSource } from './scan';

export function sidecarYaml(slug: string, exif: ExifDefaults): string {
  const { date, ...rest } = exif;
  return stringify({ title: slug, date: date ?? new Date().toISOString().slice(0, 10), alt: '', ...rest, draft: false });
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
  for (const file of source.kind === 'hdr' ? [source.sdr, source.hdr] : [source.sdr]) {
    try {
      exif = await readExifDefaults(file);
    } catch {
      continue; // unreadable EXIF only costs prefill; the owner edits the YAML anyway
    }
    if (Object.keys(exif).length) break;
  }
  await writeFile(path, sidecarYaml(source.slug, exif), { flag: 'wx' });
  return 'created';
}
