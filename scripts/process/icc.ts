/** Reads the (primaries, transfer, matrix, full-range) bytes of an ICC profile's `cicp` tag, if present. */
export function readIccCicp(icc: Buffer | undefined): [number, number, number, number] | undefined {
    if (!icc || icc.length < 132) {
        return undefined;
    }

    const count = icc.readUInt32BE(128);

    for (let i = 0; i < count; i++) {
        const at = 132 + i * 12;

        if (at + 12 > icc.length) {
            return undefined;
        }

        if (icc.toString('latin1', at, at + 4) !== 'cicp') {
            continue;
        }

        const off = icc.readUInt32BE(at + 4) + 8;

        if (off + 4 > icc.length) {
            return undefined;
        }

        return [icc[off] ?? 0, icc[off + 1] ?? 0, icc[off + 2] ?? 0, icc[off + 3] ?? 0];
    }

    return undefined;
}

/** Inserts an ICC profile as APP2 right after SOI (and JFIF APP0 if present). Profile must fit one segment. */
export function attachIcc(jpeg: Buffer, icc: Buffer): Buffer {
    const seg = Buffer.concat([Buffer.from('ICC_PROFILE\0\x01\x01', 'latin1'), icc]);

    if (seg.length + 2 > 0xffff) {
        throw new Error('ICC profile too large for one APP2 segment');
    }

    const head = Buffer.from([0xff, 0xe2, (seg.length + 2) >> 8, (seg.length + 2) & 0xff]);
    const at = jpeg[2] === 0xff && jpeg[3] === 0xe0 ? 4 + jpeg.readUInt16BE(4) : 2;

    return Buffer.concat([jpeg.subarray(0, at), head, seg, jpeg.subarray(at)]);
}

/** The rXYZ, gXYZ, bXYZ colorants of an ICC profile as nine numbers, or undefined if any is missing. */
export function readIccColorants(icc: Buffer | undefined): number[] | undefined {
    if (!icc || icc.length < 132) {
        return undefined;
    }

    const count = icc.readUInt32BE(128);
    const found = new Map<string, number[]>();

    for (let i = 0; i < count; i++) {
        const at = 132 + i * 12;

        if (at + 12 > icc.length) {
            return undefined;
        }

        const sig = icc.toString('latin1', at, at + 4);
        const off = icc.readUInt32BE(at + 4);

        if (!['rXYZ', 'gXYZ', 'bXYZ'].includes(sig) || off + 20 > icc.length) {
            continue;
        }

        found.set(
            sig,
            [8, 12, 16].map((d) => icc.readInt32BE(off + d) / 65536),
        );
    }

    const all = ['rXYZ', 'gXYZ', 'bXYZ'].flatMap((k) => found.get(k) ?? []);

    return all.length === 9 ? all : undefined;
}
