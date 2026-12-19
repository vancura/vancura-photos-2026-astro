import { expect, test } from 'vitest';
import type { Photo } from '../../src/content/load';
import { blurbToHtml, cameraLines, describe, formatDate } from '../../src/lib/text';

const p = (o: Partial<Photo>): Photo => ({
  title: 't',
  date: '2024-01-01',
  alt: 'alt',
  focus: [0.5, 0.5],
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
  expect(cameraLines(p({ camera: 'GFX100 II', shutter: '1/250', aperture: 5.6, iso: 100, exposure_comp: -0.7 }))).toEqual([
    'GFX100 II',
    '1/250 s   f/5.6   ISO 100   -0.7 EV',
  ]);
  expect(cameraLines(p({ aperture: 8, exposure_comp: 0 }))).toEqual(['f/8']);
  expect(cameraLines(p({}))).toEqual([]);
});

test('formatDate', () => expect(formatDate('2024-03-02')).toBe('2 March 2024'));

test('describe uses the first blurb sentence, else alt', () => {
  expect(describe(p({ blurb: 'Shot at *dawn*. Cold.', alt: 'x' }))).toBe('Shot at dawn.');
  expect(describe(p({ alt: 'Fog over the river' }))).toBe('Fog over the river');
});

test('blurbToHtml renders inline Markdown and escapes raw HTML', () => {
  expect(blurbToHtml('a *b* <script>x</script>')).toBe('a <em>b</em> &lt;script&gt;x&lt;/script&gt;');
});
