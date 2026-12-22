/**
 * A small random number generator (0 up to 1). The same seed gives the same sequence, so rendering a photo twice gives
 * identical files, and so identical file names.
 */
function mulberry32(seed: number): () => number {
    let a = seed >>> 0;

    return () => {
        a = (a + 0x6d2b79f5) >>> 0;

        let t = a;

        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);

        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** 16 to 8 bit with seeded triangular-PDF dither (+-1 LSB); works per sample, so it is channel-agnostic. */
export function quantize16To8(data: Uint16Array, seed: number): Uint8Array {
    const rand = mulberry32(seed);
    const out = new Uint8Array(data.length);

    for (let i = 0; i < data.length; i++) {
        const v = Math.round((data[i] ?? 0) / 257 + (rand() - rand()));

        out[i] = Math.min(255, Math.max(0, v));
    }

    return out;
}
