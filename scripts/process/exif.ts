import { readFile } from 'node:fs/promises';
import exifr from 'exifr';
import type { PhotoMeta } from '../../src/content/schema';

/** The photo.yaml fields that can be filled in from EXIF; those the file does not have are left out. */
export type ExifDefaults = Partial<
    Pick<PhotoMeta, 'date' | 'camera' | 'lens' | 'focal_length' | 'shutter' | 'aperture' | 'iso' | 'exposure_comp'>
>;

const pick = [
    'Make',
    'Model',
    'LensModel',
    'FocalLength',
    'ExposureTime',
    'FNumber',
    'ISO',
    'ExposureCompensation',
    'DateTimeOriginal',
];
/** The value if it is a finite number, else undefined. */
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** The value, trimmed, if it is text with something in it, else undefined. */
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/** Nicer names for cameras whose EXIF make and model read as a product code. Add a line per camera. */
const CAMERA_NAMES = new Map([['SONY ILCE-7M3', 'Sony α7 III']]);

/** The same for lenses, by EXIF lens model. */
const LENS_NAMES = new Map([
    ['FE 16-35mm F2.8 GM', 'Sony FE 16-35mm f/2.8 GM'],
    ['Sony FE 16-35mm f2.8 GM (SEL1635GM)', 'Sony FE 16-35mm f/2.8 GM'],
    ['FE 70-300mm F4.5-5.6 G OSS', 'Sony FE 70-300mm F4.5-5.6 G OSS'],
]);

const pad = (n: number) => String(n).padStart(2, '0');

/** The day as `YYYY-MM-DD` in the local time zone; `toISOString` would give the UTC day. */
export const localDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Thrown when the file was read but its EXIF block could not be parsed. */
export class ExifParseError extends Error {
    override name = 'ExifParseError';
}

/** EXIF exposure time as written in photo.yaml: `1/250` when the reciprocal is whole, else decimal seconds. */
export function shutterText(seconds: number): string {
    if (seconds >= 1) {
        return String(seconds);
    }

    const r = 1 / seconds;

    return seconds <= 0.25 || Math.abs(r - Math.round(r)) < 0.01
        ? `1/${Math.round(r)}`
        : String(Number(seconds.toFixed(1)));
}

/**
 * Reads date, camera, lens and exposure from a photo's EXIF, or `{}` if it has none. The make is put before the model
 * unless the model already starts with it, and CAMERA_NAMES and LENS_NAMES replace the names they list. An
 * iPhone's lens is left out. Throws ExifParseError for a damaged EXIF block.
 */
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

    if (!t) {
        return {};
    }

    const make = str(t.Make);
    const model = str(t.Model);
    const time = num(t.ExposureTime);
    const d: unknown = t.DateTimeOriginal;

    const date = d instanceof Date && !Number.isNaN(d.getTime()) ? localDay(d) : undefined;

    const rawCamera =
        model && make && !model.toLowerCase().startsWith(make.toLowerCase()) ? `${make} ${model}` : (model ?? make);

    const camera = rawCamera && (CAMERA_NAMES.get(rawCamera) ?? rawCamera);
    const rawLens = str(t.LensModel);

    // An iPhone's only repeats the camera and the exposure: "iPhone 18 Pro Max back triple camera 6.93mm f/1.48".
    const lens = rawLens && !/^iphone\b/i.test(rawLens) ? (LENS_NAMES.get(rawLens) ?? rawLens) : undefined;

    const focal = num(t.FocalLength);

    // A lens without electronics gives 0. One decimal: phones give values like 6.764999866.
    const focal_length = focal === undefined || focal <= 0 ? undefined : Number(focal.toFixed(1));

    const shutter = time === undefined || time <= 0 ? undefined : shutterText(time);
    const fNumber = num(t.FNumber);
    // A lens without electronics gives 0. One decimal: phones give values like 1.7799999.
    const aperture = fNumber === undefined || fNumber <= 0 ? undefined : Number(fNumber.toFixed(1));
    const iso = num(t.ISO);
    const comp = num(t.ExposureCompensation);

    // One decimal, as cameras show it: some files give -3.299999952316284 or 0.3333333333333333.
    const exposure_comp = comp === undefined ? undefined : Number(comp.toFixed(1));

    // only defined values are set (exactOptionalPropertyTypes)
    return {
        ...(date !== undefined && { date }),
        ...(camera !== undefined && { camera }),
        ...(lens !== undefined && { lens }),
        ...(focal_length !== undefined && { focal_length }),
        ...(shutter !== undefined && { shutter }),
        ...(aperture !== undefined && { aperture }),
        ...(iso !== undefined && { iso }),
        ...(exposure_comp !== undefined && { exposure_comp }),
    };
}
