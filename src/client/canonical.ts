/** Points `<link rel=canonical>` at `path` on the origin it already names, so Share and bookmarks follow client-side navigation. */
export function setCanonical(path: string): void {
    const link = document.querySelector<HTMLLinkElement>('link[rel=canonical]');

    if (link) {
        link.href = new URL(path, link.href).href;
    }
}
