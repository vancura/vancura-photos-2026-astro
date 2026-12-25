import { Lexer, Marked, type Token } from 'marked';
import type { Photo } from '../content/load';

// In its own module so the client can format dates without bundling marked.
export { formatDate } from './date';

/**
 * Up to three lines for the camera panel: camera, lens, exposure (`45mm   1/250s   ƒ/8   ISO 100   +1 EV`). Unknown
 * values are left out. `f/` becomes `ƒ/` here, also in lens names: the font has the glyph, but no OpenType feature for it.
 */
export function cameraLines(p: Photo): string[] {
    const comp = p.exposure_comp;

    const exposure = [
        p.focal_length && `${p.focal_length}mm`,
        p.shutter && `${p.shutter}s`,
        p.aperture && `f/${p.aperture}`,
        p.iso && `ISO ${p.iso}`,
        comp && `${comp > 0 ? '+' : ''}${comp} EV`,
    ]
        .filter(Boolean)
        .join('   ');

    return [p.camera, p.lens, exposure]
        .filter((l): l is string => Boolean(l))
        .map((l) => l.replace(/\bf\/(?=\d)/g, 'ƒ/'));
}

/** Makes text safe to put into HTML, attribute values in double quotes included. */
export const escapeHtml = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** True for http(s), mailto, or a site-relative path; not protocol-relative (`//host`, `/\host`). */
const safeHref = (href: string) => /^(https?:|mailto:|\/(?![/\\]))/i.test(href);

/**
 * The Markdown renderer for blurbs. Raw HTML in a blurb is shown as text, never injected. Links keep only safe URLs
 * (others show their text) and images show their alt text only, so a blurb cannot load remote content or run script.
 */
const inline = new Marked({
    renderer: {
        html: ({ text }) => escapeHtml(text),
        link(token) {
            return safeHref(token.href) ? false : this.parser.parseInline(token.tokens);
        },
        image: ({ text }) => escapeHtml(text),
    },
});

/** A blurb from photo.yaml (inline Markdown: links, emphasis) as HTML that is safe to inject. */
export function blurbToHtml(blurb: string): string {
    return inline.parseInline(blurb, { async: false });
}

/** The text of parsed Markdown without its formatting. */
function plain(tokens: Token[]): string {
    return tokens
        .map((t) => ('tokens' in t && t.tokens ? plain(t.tokens) : 'text' in t ? String(t.text) : t.raw))
        .join('');
}

/**
 * One plain sentence about the photo, for meta descriptions and RSS: the blurb's first sentence, or the alt text if
 * there is no blurb.
 */
export function describe(p: Photo): string {
    if (!p.blurb) {
        return p.alt;
    }

    const text = plain(Lexer.lexInline(p.blurb)).replace(/\s+/g, ' ').trim();

    return text.split(/(?<=[.!?])\s/)[0] ?? p.alt;
}
