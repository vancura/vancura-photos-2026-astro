import type { Photo } from '../content/load';
import { cameraLines } from './text';

/** What the browser gets for each photo (/photos.json): the display fields only. */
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
> & { camera: string[] };

/** Prepares one photo for the browser: camera and exposure become ready-made lines. */
export function toClientPhoto(p: Photo): ClientPhoto {
    return {
        slug: p.slug,
        title: p.title,
        location: p.location,
        date: p.date,
        alt: p.alt,
        camera: cameraLines(p),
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
