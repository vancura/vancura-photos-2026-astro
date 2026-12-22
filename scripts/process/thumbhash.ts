import sharp from 'sharp';
import { rgbaToThumbHash } from 'thumbhash';
import { THUMBHASH_BOX } from './config';

/** Base64 thumbhash of an 8-bit RGB raw image, fitted into 100x100. */
export async function thumbhashOf(rgb8: Uint8Array, width: number, height: number): Promise<string> {
    const { data, info } = await sharp(rgb8, { raw: { width, height, channels: 3 } })
        .resize(THUMBHASH_BOX, THUMBHASH_BOX, { fit: 'inside' })
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });

    return Buffer.from(rgbaToThumbHash(info.width, info.height, data)).toString('base64');
}
