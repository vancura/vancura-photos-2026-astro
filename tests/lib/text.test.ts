import { expect, test } from 'vitest';
import type { Photo } from '../../src/content/load';
import { formatDate } from '../../src/lib/date';
import { cameraLines } from '../../src/lib/text';

const p = (o: Partial<Photo>): Photo => ({
    title: 't',
    date: '2024-01-01',
    alt: 'alt',
    focus: [0.5, 0.5],
    top_panel_black: false,
    bottom_panel_black: false,
    slug: 's',
    width: 1,
    height: 1,
    hdr: false,
    thumbhash: '',
    sources: [],
    og: '',
    inputHash: '',
    ...o,
});

test('exposure line', () => {
    expect(
        cameraLines(p({ camera: 'GFX100 II', shutter: '1/250', aperture: 5.6, iso: 100, exposure_comp: -0.7 })),
    ).toEqual(['GFX100 II', '1/250s   ƒ/5.6   ISO 100   -0.7 EV']);
    expect(cameraLines(p({ aperture: 8, exposure_comp: 0 }))).toEqual(['ƒ/8']);
    expect(cameraLines(p({ lens: 'GF 45mm f/4' }))).toEqual(['GF 45mm ƒ/4']);
    expect(cameraLines(p({ focal_length: 16, shutter: '2' }))).toEqual(['16mm   2s']);
    expect(cameraLines(p({}))).toEqual([]);
});

test('formatDate', () => expect(formatDate('2024-03-02')).toBe('March 2, 2024'));
