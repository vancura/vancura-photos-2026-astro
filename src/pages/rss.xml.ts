import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import { blurbToHtml, describe, escapeHtml } from '../lib/text';
import { loadPhotos, ORIGIN, pickSource } from '../lib/site';

/** Builds the RSS feed at /rss.xml: every photo, newest first, as an image about 1600 px wide with its blurb. */
export async function GET(context: APIContext) {
    const photos = await loadPhotos();

    return rss({
        title: 'vancura.photos',
        description: 'New photos on vancura.photos.',
        site: context.site ?? ORIGIN,
        trailingSlash: false, // item links and GUIDs match the canonicals and the sitemap
        items: photos.map((p) => ({
            title: p.title,
            pubDate: new Date(`${p.date}T00:00:00Z`),
            link: `/photos/${p.slug}`,
            description: describe(p),
            content: `<img src="${pickSource(p.sources, 1600)?.url ?? ''}" alt="${escapeHtml(p.alt)}">${p.blurb ? `<p>${blurbToHtml(p.blurb)}</p>` : ''}`,
        })),
    });
}
