import { expect, test, vi } from 'vitest';
import type { Photo } from '../../src/content/load';

const alt = `Tom & Jerry <b> "quoted" > end`;
const photo: Photo = {
    title: 't',
    date: '2024-01-01',
    alt,
    focus: [0.5, 0.5],
    top_panel_black: false,
    bottom_panel_black: false,
    slug: 's',
    width: 1,
    height: 1,
    hdr: false,
    thumbhash: '',
    sources: [{ w: 1600, url: 'https://img.vancura.photos/s-1600.jpg' }],
    og: '',
    inputHash: '',
};

vi.mock('../../src/lib/site', async (orig) => ({
    ...(await orig<typeof import('../../src/lib/site')>()),
    loadPhotos: async () => [photo],
}));

test('the feed escapes every special character in the alt text once', async () => {
    const { GET } = await import('../../src/pages/rss.xml');
    const xml = await (await GET({ site: new URL('https://vancura.photos') } as never)).text();
    const content = /<content:encoded>([\s\S]*?)<\/content:encoded>/.exec(xml)?.[1] ?? '';

    const html = content
        .replace(/^<!\[CDATA\[|]]>$/g, '')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&');

    const attr = /alt="([^"]*)"/.exec(html)?.[1] ?? '';

    expect(attr).toBe('Tom &amp; Jerry &lt;b&gt; &quot;quoted&quot; &gt; end');
});

test.each([
    [['s-960.avif', 's-1600.avif', 's-2560.jpg', 's-3840.jpg'], 's-2560.jpg'],
    [['s-480.avif', 's-900.avif'], 's-og.jpg'],
])('the feed links a JPEG, never an AVIF: %j', async (names, want) => {
    const url = (n: string) => `https://img.vancura.photos/${n}`;
    const { sources, og } = photo;

    photo.sources = names.map((n) => ({ w: Number(/\d+/.exec(n)?.[0]), url: url(n) }));
    photo.og = url('s-og.jpg');

    try {
        const { GET } = await import('../../src/pages/rss.xml');
        const xml = await (await GET({ site: new URL('https://vancura.photos') } as never)).text();

        expect(xml).toContain(url(want));
        expect(xml).not.toContain('.avif');
    } finally {
        Object.assign(photo, { sources, og });
    }
});

test('a photo without a date has no pubDate', async () => {
    const { GET } = await import('../../src/pages/rss.xml');
    const feed = async () => (await GET({ site: new URL('https://vancura.photos') } as never)).text();

    expect(await feed()).toContain('<pubDate>Mon, 01 Jan 2024');

    const { date } = photo;

    delete photo.date;

    try {
        expect(await feed()).not.toContain('<pubDate>');
    } finally {
        Object.assign(photo, { date });
    }
});

/** The HTML of the only item in a feed whose photo has these fields on top. */
async function itemHtml(extra: Partial<Photo>): Promise<string> {
    const before = { ...photo };

    Object.assign(photo, extra);

    try {
        const { GET } = await import('../../src/pages/rss.xml');
        const xml = await (await GET({ site: new URL('https://vancura.photos') } as never)).text();

        return (/<content:encoded>([\s\S]*?)<\/content:encoded>/.exec(xml)?.[1] ?? '')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&amp;/g, '&');
    } finally {
        for (const key of Object.keys(extra)) {
            Reflect.deleteProperty(photo, key);
        }

        Object.assign(photo, before);
    }
}

test('the feed prefers the JPEG made for it', async () => {
    const html = await itemHtml({ feed: 'https://img.vancura.photos/s-1600-feed.jpg' });

    expect(html).toContain('<img src="https://img.vancura.photos/s-1600-feed.jpg"');
});

test('the feed shows place and date, then the blurb', async () => {
    const html = await itemHtml({ location: 'Berlin & Prague', blurb: 'A *fine* day.' });

    expect(html).toMatch(/><p>Berlin &amp; Prague, January 1, 2024<\/p><p>A <em>fine<\/em> day\.<\/p>$/);
});

test('a photo without place, date and blurb is only an image in the feed', async () => {
    expect(await itemHtml({ date: undefined } as unknown as Partial<Photo>)).toMatch(/^<img [^>]*>$/);
});

test('links in a blurb lead to the live site from a feed reader', async () => {
    const html = await itemHtml({ blurb: 'See [the other one](/photos/x) and [this](https://example.com/a).' });

    expect(html).toContain('<a href="https://vancura.photos/photos/x">');
    expect(html).toContain('<a href="https://example.com/a">');
});
