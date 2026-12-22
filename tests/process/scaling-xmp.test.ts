import { crc32, deflateSync } from 'node:zlib';
import { expect, test, vi } from 'vitest';
import { peakFromXmp } from '../../scripts/process/scaling';

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const KEYWORD = 'XML:com.adobe.xmp';

const xmp = (nits: string) => `<x:xmpmeta><rdf:Description hdr_metadata:ccv_max_luminance_nits="${nits}"/></x:xmpmeta>`;

function chunk(type: string, data: Buffer, declaredLength = data.length): Buffer {
    const out = Buffer.alloc(data.length + 12);

    out.writeUInt32BE(declaredLength, 0);
    out.write(type, 4, 'latin1');

    data.copy(out, 8);

    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);

    return out;
}

const itxt = (flag: number, method: number, data: Buffer, keyword = KEYWORD) =>
    Buffer.concat([Buffer.from(`${keyword}\0`, 'latin1'), Buffer.from([flag, method, 0, 0]), data]);

const png = (...chunks: Buffer[]) =>
    Buffer.concat([SIGNATURE, chunk('IHDR', Buffer.alloc(13)), ...chunks, chunk('IDAT', Buffer.alloc(5))]);

test('a compressed iTXt chunk gives its value without a warning', () => {
    const onProblem = vi.fn();
    const data = png(chunk('iTXt', itxt(1, 0, deflateSync(Buffer.from(xmp('4321.5'), 'utf8')))));

    expect(peakFromXmp(data, onProblem)).toBeCloseTo(4321.5, 6);
    expect(onProblem).not.toHaveBeenCalled();
});

test('a PNG without the peak metadata is silent', () => {
    const onProblem = vi.fn();

    expect(peakFromXmp(png(), onProblem)).toBeUndefined();
    expect(peakFromXmp(png(chunk('iTXt', itxt(0, 0, Buffer.from('<x/>')))), onProblem)).toBeUndefined();
    expect(onProblem).not.toHaveBeenCalled();
});

test.each([
    ['corrupt zlib data', png(chunk('iTXt', itxt(1, 0, Buffer.from('not zlib at all')))), /cannot decompress/],
    ['unknown compression method', png(chunk('iTXt', itxt(1, 7, Buffer.from('x')))), /compression method 7/],
    [
        'a value that is not a number',
        png(chunk('iTXt', itxt(0, 0, Buffer.from(xmp('abc'))))),
        /"abc" is not a positive/,
    ],
    ['a chunk length past the end', png(chunk('iTXt', itxt(0, 0, Buffer.from('x')), 99999)), /runs past the end/],
    ['a header with no terminators', png(chunk('iTXt', Buffer.from(`${KEYWORD}\0\0\0`, 'latin1'))), /truncated/],
])('%s warns with the reason and returns undefined', (_name, data, reason) => {
    const onProblem = vi.fn();

    expect(peakFromXmp(data, onProblem)).toBeUndefined();
    expect(onProblem).toHaveBeenCalledOnce();
    expect(onProblem.mock.calls[0]?.[0]).toMatch(reason);
});

test('a decompression bomb is cut off instead of exhausting memory', () => {
    const onProblem = vi.fn();
    const bomb = deflateSync(Buffer.alloc(16 * 1024 * 1024));

    expect(peakFromXmp(png(chunk('iTXt', itxt(1, 0, bomb))), onProblem)).toBeUndefined();
    expect(onProblem).toHaveBeenCalledOnce();
});
