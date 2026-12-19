import type { Photo } from '../content/load';
import { blurbToHtml, cameraLines } from './text';

export type ClientPhoto = {
  slug: string;
  title: string;
  date: string;
  alt: string;
  blurbHtml?: string;
  camera: string[];
  width: number;
  height: number;
  hdr: boolean;
  focus: [number, number];
  thumbhash: string;
  sources: { w: number; url: string }[];
};

export function toClientPhoto(p: Photo): ClientPhoto {
  return {
    slug: p.slug,
    title: p.title,
    date: p.date,
    alt: p.alt,
    ...(p.blurb ? { blurbHtml: blurbToHtml(p.blurb) } : {}),
    camera: cameraLines(p),
    width: p.width,
    height: p.height,
    hdr: p.hdr,
    focus: p.focus,
    thumbhash: p.thumbhash,
    sources: p.sources,
  };
}
