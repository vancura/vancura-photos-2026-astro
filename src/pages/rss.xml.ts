import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import type { Photo } from '../content/load';
import { loadPhotos, ORIGIN, pickSource } from '../lib/site';
import { blurbToHtml, describe, escapeHtml } from '../lib/text';

/** The JPEG nearest 1600 px, else the link preview image: some feed readers cannot show AVIF. */
const feedImage = (p: Photo): string =>
    pickSource(
        p.sources.filter((s) => s.url.endsWith('.jpg')),
        1600,
    )?.url ?? p.og;

/** Builds the RSS feed at /rss.xml: every photo, newest first, as a JPEG with its blurb. */
export async function GET(context: APIContext) {
    const photos = await loadPhotos();

    return rss({
        title: 'vancura.photos',
        description: 'New photos on vancura.photos.',
        site: context.site ?? ORIGIN,
        trailingSlash: false, // item links and GUIDs match the canonicals and the sitemap
        items: photos.map((p) => ({
            title: p.title,
            ...(p.date && { pubDate: new Date(`${p.date}T00:00:00Z`) }),
            link: `/photos/${p.slug}`,
            description: describe(p),
            content: `<img src="${feedImage(p)}" alt="${escapeHtml(p.alt)}">${p.blurb ? `<p>${blurbToHtml(p.blurb)}</p>` : ''}`,
        })),
    });
}
