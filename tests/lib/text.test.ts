import { expect, test } from 'vitest';
import type { Photo } from '../../src/content/load';
import { formatDate } from '../../src/lib/date';
import { blurbToHtml, cameraLines, describe } from '../../src/lib/text';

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

test('describe uses the first blurb sentence, else alt', () => {
    expect(describe(p({ blurb: 'Shot at *dawn*. Cold.', alt: 'x' }))).toBe('Shot at dawn.');
    expect(describe(p({ alt: 'Fog over the river' }))).toBe('Fog over the river');
});

test('blurbToHtml renders inline Markdown and escapes raw HTML', () => {
    expect(blurbToHtml('a *b* <script>x</script>')).toBe('a <em>b</em> &lt;script&gt;x&lt;/script&gt;');
});

test('blurbToHtml keeps http, mailto and site-relative links and their formatting', () => {
    expect(blurbToHtml('[*a*](https://x.test/p "t")')).toBe('<a href="https://x.test/p" title="t"><em>a</em></a>');
    expect(blurbToHtml('[a](mailto:me@x.test)')).toContain('href="mailto:me@x.test"');
    expect(blurbToHtml('[a](/photos/b)')).toContain('href="/photos/b"');
});

test('blurbToHtml renders links with other schemes or protocol-relative links as escaped text', () => {
    for (const href of ['javascript:alert(1)', 'data:text/html,x', '//evil.test/x', '/\\evil.test/x']) {
        expect(blurbToHtml(`[<b>x</b> *y*](${href})`)).toBe('&lt;b&gt;x&lt;/b&gt; <em>y</em>');
    }
});

test('blurbToHtml renders an image as its escaped alt text only', () => {
    expect(blurbToHtml('![a "<b>"](https://any.test/p.gif)')).toBe('a &quot;&lt;b&gt;&quot;');
});
