import type { Photo } from '../content/load';

/**
 * Up to three lines for the camera panel: camera, lens, exposure (`45mm   1/250s   ƒ/8   ISO 100   +1 EV`). Unknown
 * values are left out. `f/` becomes `ƒ/` here, also in lens names: the font has the glyph, but no OpenType feature for it.
 */
export function cameraLines(p: Photo): string[] {
    const comp = p.exposure_comp;

    const exposure = [
        p.focal_length && `${p.focal_length}mm`,
        p.shutter && `${p.shutter}s`,
        p.aperture && `f/${p.aperture}`,
        p.iso && `ISO ${p.iso}`,
        comp && `${comp > 0 ? '+' : ''}${comp} EV`,
    ]
        .filter(Boolean)
        .join('   ');

    return [p.camera, p.lens, exposure]
        .filter((l): l is string => Boolean(l))
        .map((l) => l.replace(/\bf\/(?=\d)/g, 'ƒ/'));
}

/** Makes text safe to put into HTML, attribute values in double quotes included. */
export const escapeHtml = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
