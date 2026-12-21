import { Lexer, Marked, type Token } from 'marked';
import type { Photo } from '../content/load';

// In its own module so the client can format dates without bundling marked.
export { formatDate } from './date';

export function cameraLines(p: Photo): string[] {
  const comp = p.exposure_comp;

  const exposure = [
    p.shutter && `${p.shutter} s`,
    p.aperture && `f/${p.aperture}`,
    p.iso && `ISO ${p.iso}`,
    comp && `${comp > 0 ? '+' : ''}${comp} EV`,
  ]
    .filter(Boolean)
    .join('   ');

  return [p.camera, p.lens, exposure].filter((l): l is string => Boolean(l));
}

export const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// http(s), mailto, or a site-relative path; not protocol-relative (`//host`, `/\host`).
const safeHref = (href: string) => /^(https?:|mailto:|\/(?![/\\]))/i.test(href);

// Raw HTML in a blurb is shown as text, never injected. Links keep only safe URLs (others show their text) and images
// show their alt text only, so a blurb cannot load remote content or run script.
const inline = new Marked({
  renderer: {
    html: ({ text }) => escapeHtml(text),
    link(token) {
      return safeHref(token.href) ? false : this.parser.parseInline(token.tokens);
    },
    image: ({ text }) => escapeHtml(text),
  },
});

export function blurbToHtml(blurb: string): string {
  return inline.parseInline(blurb, { async: false });
}

function plain(tokens: Token[]): string {
  return tokens
    .map((t) => ('tokens' in t && t.tokens ? plain(t.tokens) : 'text' in t ? String(t.text) : t.raw))
    .join('');
}

export function describe(p: Photo): string {
  if (!p.blurb) {
    return p.alt;
  }

  const text = plain(Lexer.lexInline(p.blurb)).replace(/\s+/g, ' ').trim();

  return text.split(/(?<=[.!?])\s/)[0] ?? p.alt;
}
