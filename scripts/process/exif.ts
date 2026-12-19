import { readFile } from 'node:fs/promises';
import exifr from 'exifr';
import type { PhotoMeta } from '../../src/content/schema';

export type ExifDefaults = Partial<
  Pick<PhotoMeta, 'date' | 'camera' | 'lens' | 'shutter' | 'aperture' | 'iso' | 'exposure_comp'>
>;

const pick = ['Make', 'Model', 'LensModel', 'ExposureTime', 'FNumber', 'ISO', 'ExposureCompensation', 'DateTimeOriginal'];
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const pad = (n: number) => String(n).padStart(2, '0');

/** Thrown when the file was read but its EXIF block could not be parsed. */
export class ExifParseError extends Error {
  override name = 'ExifParseError';
}

export async function readExifDefaults(file: string): Promise<ExifDefaults> {
  // I/O errors propagate. The whole file is read because exifr's path overload fails with
  // 'The "options" argument must be of type object' on current Node (its fs.open call is outdated).
  const buf = await readFile(file);
  let t: Record<string, unknown> | undefined;
  try {
    // pick + gps:false: GPS tags are never parsed.
    t = await exifr.parse(buf, { pick, gps: false });
  } catch (e) {
    throw new ExifParseError(e instanceof Error ? e.message : String(e), { cause: e });
  }
  if (!t) return {};
  const make = str(t.Make);
  const model = str(t.Model);
  const time = num(t.ExposureTime);
  const d: unknown = t.DateTimeOriginal;
  const out: ExifDefaults = {
    date: d instanceof Date && !Number.isNaN(d.getTime()) ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : undefined,
    camera: model && make && !model.toLowerCase().startsWith(make.toLowerCase()) ? `${make} ${model}` : (model ?? make),
    lens: str(t.LensModel),
    shutter: time === undefined || time <= 0 ? undefined : time < 1 ? `1/${Math.round(1 / time)}` : String(time),
    aperture: num(t.FNumber),
    iso: num(t.ISO),
    exposure_comp: num(t.ExposureCompensation),
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined));
}
