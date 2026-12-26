import type { Photo } from '../content/load';
import { blurbToHtml, cameraLines, describe } from './text';

/** What the browser gets for each photo (/photos.json): the display fields only, with the texts already prepared. */
export type ClientPhoto = Pick<
    Photo,
    | 'slug'
    | 'title'
    | 'location'
    | 'date'
    | 'alt'
    | 'width'
    | 'height'
    | 'hdr'
    | 'focus'
    | 'top_panel_black'
    | 'bottom_panel_black'
    | 'thumbhash'
    | 'sources'
    | 'thumbs'
> & { blurbHtml?: string; camera: string[]; description: string };

/** Prepares one photo for the browser: the blurb becomes safe HTML, camera and exposure become ready-made lines. */
export function toClientPhoto(p: Photo): ClientPhoto {
    return {
        slug: p.slug,
        title: p.title,
        location: p.location,
        date: p.date,
        alt: p.alt,
        ...(p.blurb ? { blurbHtml: blurbToHtml(p.blurb) } : {}),
        camera: cameraLines(p),
        description: describe(p),
        width: p.width,
        height: p.height,
        hdr: p.hdr,
        focus: p.focus,
        top_panel_black: p.top_panel_black,
        bottom_panel_black: p.bottom_panel_black,
        thumbhash: p.thumbhash,
        sources: p.sources,
        thumbs: p.thumbs,
    };
}
