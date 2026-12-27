import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import type { Photo } from '../content/load';
import { placeAndDate } from '../lib/date';
import { loadPhotos, ORIGIN, pickSource } from '../lib/site';
import { blurbToHtml, describe, escapeHtml } from '../lib/text';

/**
 * The JPEG made for the feed, else (an HDR photo) the JPEG nearest 1600 px, else the link preview image: some feed
 * readers cannot show AVIF.
 */
const feedImage = (p: Photo): string =>
    p.feed ??
    pickSource(
        p.sources.filter((s) => s.url.endsWith('.jpg')),
        1600,
    )?.url ??
    p.og;

/** An item's HTML: the image, then place and date, then the blurb. The last two only if the photo has them. */
function itemHtml(p: Photo): string {
    const place = placeAndDate(p);

    // a feed reader has no page address to resolve `/photos/x` against
    const blurb = p.blurb && blurbToHtml(p.blurb).replaceAll('<a href="/', `<a href="${ORIGIN}/`);

    return [
        `<img src="${feedImage(p)}" alt="${escapeHtml(p.alt)}">`,
        place && `<p>${escapeHtml(place)}</p>`,
        blurb && `<p>${blurb}</p>`,
    ]
        .filter(Boolean)
        .join('');
}

/** The day a feed reader sorts by: when the photo went online, else when it was taken. */
const feedDate = (p: Photo): string | undefined => p.published ?? p.date;

/** Builds the RSS feed at /rss.xml: every photo, newest `feedDate` first, as a JPEG with its place, date and blurb. */
export async function GET(context: APIContext) {
    // the sort is stable: photos of the same day stay in the site's order
    const photos = (await loadPhotos()).sort((a, b) => (feedDate(b) ?? '').localeCompare(feedDate(a) ?? ''));

    return rss({
        title: 'Václav Vančura Photography',
        description: 'New photos on vancura.photos.',
        site: context.site ?? ORIGIN,
        trailingSlash: false, // item links and GUIDs match the canonicals and the sitemap
        items: photos.map((p) => {
            const date = feedDate(p);

            return {
                title: p.title,
                ...(date && { pubDate: new Date(`${date}T00:00:00Z`) }),
                link: `/photos/${p.slug}`,
                description: describe(p),
                content: itemHtml(p),
            };
        }),
    });
}
