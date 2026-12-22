import { expect, test } from 'vitest';
import { packHdrRaw } from '../../scripts/process/pack';

test('packs RGBA1010102 little-endian: R bits 0-9, G 10-19, B 20-29, A=3 in 30-31', () => {
    // 65535 -> 1023, 0 -> 0, 32768 -> round(32768 * 1023 / 65535) = 512
    const buf = packHdrRaw(new Uint16Array([65535, 0, 32768]), 1, 1);

    expect(buf.length).toBe(4);

    // 0xC0000000 | 512 << 20 | 0 << 10 | 1023 = 0xC00003FF | 0x20000000 = 0xE00003FF
    expect(Array.from(buf)).toEqual([0xff, 0x03, 0x00, 0xe0]);
});

test('packs several pixels in row order', () => {
    const buf = packHdrRaw(new Uint16Array([0, 0, 0, 65535, 65535, 65535]), 2, 1);

    expect(buf.readUInt32LE(0)).toBe(0xc0000000);
    expect(buf.readUInt32LE(4)).toBe(0xffffffff);
});

test('rejects a buffer that is not width * height * 3', () => {
    expect(() => packHdrRaw(new Uint16Array(4), 1, 1)).toThrow(/length/);
});
