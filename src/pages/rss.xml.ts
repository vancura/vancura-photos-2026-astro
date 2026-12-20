import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import { blurbToHtml, describe } from '../lib/text';
import { loadPhotos, pickSource } from '../lib/site';

export async function GET(context: APIContext) {
  const photos = await loadPhotos();
  return rss({
    title: 'vancura.photos',
    description: 'New photos on vancura.photos.',
    site: context.site ?? 'https://vancura.photos',
    trailingSlash: false, // item links and GUIDs match the canonicals and the sitemap
    items: photos.map((p) => ({
      title: p.title,
      pubDate: new Date(`${p.date}T00:00:00Z`),
      link: `/photos/${p.slug}`,
      description: describe(p),
      content: `<img src="${pickSource(p.sources, 1600)?.url ?? ''}" alt="${p.alt.replace(/"/g, '&quot;')}">${p.blurb ? `<p>${blurbToHtml(p.blurb)}</p>` : ''}`,
    })),
  });
}
