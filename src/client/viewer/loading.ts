/**
 * Downloads an image, reporting how far it is (0 to 1), which an `<img>` cannot tell. Needs the image host to let the
 * site read its files (CORS, see DEPLOY.md); rejects if it does not.
 */
export async function download(url: string, init: RequestInit, onProgress: (done: number) => void): Promise<Blob> {
    const res = await fetch(url, init);

    if (!res.ok || !res.body) {
        throw new Error(`HTTP ${res.status}`);
    }

    const total = Number(res.headers.get('content-length')); // 0 if missing: the ring stays empty
    let loaded = 0;

    const counted = res.body.pipeThrough(
        new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
            transform(chunk, controller) {
                loaded += chunk.length;

                if (total > 0) {
                    onProgress(Math.min(1, loaded / total));
                }

                controller.enqueue(chunk);
            },
        }),
    );

    return new Response(counted, { headers: res.headers }).blob(); // the headers carry the blob's image type
}

/** A ring in the middle of a slot that fills up while its photo downloads. */
export function progressRing(): { el: HTMLElement; set(done: number): void } {
    const el = document.createElement('div');

    el.className =
        'viewer-progress pointer-events-none absolute inset-0 m-auto size-10 transition-opacity duration-300 motion-reduce:transition-none starting:opacity-0';
    el.role = 'progressbar';
    el.ariaLabel = 'Loading photo';

    // Turned inside the SVG, to start at the top: turning the element would turn its shadow too.
    el.innerHTML = `<svg viewBox="0 0 40 40" fill="none" stroke="#fff" stroke-width="2" aria-hidden="true">
        <circle cx="20" cy="20" r="18" stroke-opacity="0.3" />
        <circle cx="20" cy="20" r="18" pathLength="1" transform="rotate(-90 20 20)" />
    </svg>`;

    const set = (done: number): void => {
        el.ariaValueNow = String(Math.round(done * 100));
        el.style.setProperty('--done', String(done));
    };

    set(0);

    return { el, set };
}
