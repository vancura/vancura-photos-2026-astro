/** Plausible analytics, defined by the inline script in Base.astro. `q` holds the calls made before its script loads. */
declare const plausible: {
    (event: string): void;
    q?: unknown[][];
};
