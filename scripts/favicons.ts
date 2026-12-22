import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

// Regenerates apple-touch-icon.png and favicon.ico from public/favicon.svg: `pnpm run favicons`.
const dir = fileURLToPath(new URL('../public/', import.meta.url));
const svg = await readFile(`${dir}favicon.svg`);

/** The favicon as a square PNG of `size` pixels, on black. The density makes the SVG render sharp at that size. */
const png = (size: number) =>
    sharp(svg, { density: (72 * size) / 64 })
        .resize(size, size)
        .flatten({ background: '#000' })
        .png()
        .toBuffer();

await writeFile(`${dir}apple-touch-icon.png`, await png(180)); // opaque, square: iOS rounds it

const icon = await png(32);
const header = Buffer.alloc(22); // ICONDIR + one ICONDIRENTRY pointing at the embedded PNG

header.writeUInt16LE(1, 2); // type: icon
header.writeUInt16LE(1, 4); // image count
header.writeUInt8(32, 6);
header.writeUInt8(32, 7);
header.writeUInt16LE(1, 10); // colour planes
header.writeUInt16LE(32, 12); // bits per pixel
header.writeUInt32LE(icon.length, 14);
header.writeUInt32LE(22, 18);

await writeFile(`${dir}favicon.ico`, Buffer.concat([header, icon]));
