import { expect, test, vi } from 'vitest';
import type { Photo } from '../../src/content/load';
import { GET } from '../../src/pages/rss.xml';

const photo = (slug: string, dates: Pick<Photo, 'date' | 'published'>): Photo => ({
    ...dates,
    title: slug,
    alt: 'a',
    focus: [0.5, 0.5],
    top_panel_black: false,
    bottom_panel_black: false,
    slug,
    width: 1,
    height: 1,
    hdr: false,
    thumbhash: '',
    sources: [],
    og: '',
    inputHash: '',
});

// in the site's order: by the date taken, those without one last
vi.mock('../../src/lib/site', async (orig) => ({
    ...(await orig<typeof import('../../src/lib/site')>()),
    loadPhotos: async () => [
        photo('new', { date: '2024-01-01' }),
        photo('old-but-new', { date: '2018-08-03', published: '2026-12-26' }),
        photo('no-dates', {}),
        photo('only-published', { published: '2025-05-05' }),
    ],
}));

test('the feed dates and orders photos by published, else by the date taken', async () => {
    const xml = await (await GET({ site: new URL('https://vancura.photos') } as never)).text();

    const items = [...xml.matchAll(/<item>[\s\S]*?<\/item>/g)].map(([item]) => [
        /<link>.*\/(.*)<\/link>/.exec(item)?.[1],
        /<pubDate>\w+, (.{11})/.exec(item)?.[1],
    ]);

    expect(items).toEqual([
        ['old-but-new', '26 Dec 2026'],
        ['only-published', '05 May 2025'],
        ['new', '01 Jan 2024'],
        ['no-dates', undefined],
    ]);

    expect(xml).toContain('August 3, 2018'); // the text still says when it was taken
});
