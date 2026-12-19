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

export async function readExifDefaults(file: string): Promise<ExifDefaults> {
  // pick + gps:false: GPS tags are never parsed.
  const t = await exifr.parse(await readFile(file), { pick, gps: false });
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
