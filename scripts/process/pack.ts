/** Packs interleaved 16-bit PQ RGB into RGBA1010102 (little-endian, A = 3), as recorded in docs/spikes/pipeline.md. */
export function packHdrRaw(rgb16: Uint16Array, width: number, height: number): Buffer {
    if (rgb16.length !== width * height * 3) {
        throw new Error(`packHdrRaw: length ${rgb16.length} does not match ${width}x${height}x3`);
    }

    const buf = Buffer.alloc(width * height * 4);
    const to10 = (v: number | undefined): number => Math.round(((v ?? 0) * 1023) / 65535);

    for (let i = 0; i < width * height; i++) {
        const r = to10(rgb16[i * 3]);
        const g = to10(rgb16[i * 3 + 1]);
        const b = to10(rgb16[i * 3 + 2]);
        const word = (r | (g << 10) | (b << 20) | (3 * 2 ** 30)) >>> 0;

        buf.writeUInt32LE(word, i * 4);
    }

    return buf;
}
