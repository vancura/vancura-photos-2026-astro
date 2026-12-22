import sharp from 'sharp';
import { JPEG_QUALITY, OG_SIZE } from './config';

/** 1200x630 cover crop; offsets follow CSS object-position semantics (plan Global Constraints). Input: 8-bit RGB raw. */
export async function renderOg(
    rgb8: Uint8Array,
    width: number,
    height: number,
    focus: readonly [number, number],
): Promise<Buffer> {
    const { width: ow, height: oh } = OG_SIZE;
    const scale = Math.max(ow / width, oh / height);
    const rw = Math.max(ow, Math.round(width * scale));
    const rh = Math.max(oh, Math.round(height * scale));

    return sharp(rgb8, { raw: { width, height, channels: 3 } })
        .resize(rw, rh)
        .extract({
            left: Math.round((rw - ow) * focus[0]),
            top: Math.round((rh - oh) * focus[1]),
            width: ow,
            height: oh,
        })
        .jpeg({ quality: JPEG_QUALITY, chromaSubsampling: '4:4:4' })
        .toBuffer();
}
