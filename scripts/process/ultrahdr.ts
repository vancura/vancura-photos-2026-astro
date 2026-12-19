import { execFile } from 'node:child_process';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { ULTRAHDR_FLAGS } from './config';

const run = promisify(execFile);
const HINT = 'run scripts/build-ultrahdr.sh (or set ULTRAHDR_APP to a patched ultrahdr_app, see docs/spikes/pipeline.md)';

async function binary(): Promise<string> {
  const bin =
    process.env['ULTRAHDR_APP'] ?? fileURLToPath(new URL('../../tools/libultrahdr/bin/ultrahdr_app', import.meta.url));
  try {
    await access(bin);
  } catch {
    throw new Error(`ultrahdr_app not found at ${bin}: ${HINT}`);
  }
  return bin;
}

/** hdr: RGBA1010102 PQ P3; sdr: RGBA8888 P3 (alpha 255), both width x height. Returns the gain-map JPEG. */
export async function encodeGainMap(input: {
  hdr: Buffer;
  sdr: Uint8Array;
  width: number;
  height: number;
}): Promise<Buffer> {
  const bin = await binary();
  const dir = await mkdtemp(join(tmpdir(), 'uhdr-'));
  try {
    const [hdrPath, sdrPath, outPath] = ['hdr.raw', 'sdr.raw', 'out.jpg'].map((n) => join(dir, n)) as [string, string, string];
    await Promise.all([writeFile(hdrPath, input.hdr), writeFile(sdrPath, input.sdr)]);
    const args = [
      ...ULTRAHDR_FLAGS,
      '-p', hdrPath,
      '-y', sdrPath,
      '-w', String(input.width),
      '-h', String(input.height),
      '-z', outPath,
    ];
    try {
      await run(bin, args, { maxBuffer: 64 * 1024 * 1024 });
    } catch (e) {
      const stderr = e instanceof Error && 'stderr' in e ? String(e.stderr) : '';
      throw new Error(`ultrahdr_app failed (${input.width}x${input.height}): ${stderr || String(e)}`, { cause: e });
    }
    return await readFile(outPath);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Fails if the binary has the NEON wide-gamut colour bug (stock v2.0.2 returns red 245). Call once per run. */
export async function assertUltrahdrHealthy(): Promise<void> {
  const size = 64;
  const sdr = new Uint8Array(size * size * 4);
  const hdr = Buffer.alloc(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    sdr.set([255, 0, 0, 255], i * 4);
    hdr.writeUInt32LE(((1023 & 0x3ff) | (3 * 2 ** 30)) >>> 0, i * 4); // HDR red at PQ code 1023
  }
  const jpg = await encodeGainMap({ hdr, sdr, width: size, height: size });
  const { data } = await sharp(jpg).keepIccProfile().raw().toBuffer({ resolveWithObject: true });
  const red = data[0] ?? 0;
  if (red < 250) {
    throw new Error(`ultrahdr_app self-test failed: P3 red decoded as ${red}, expected >= 250 (colour bug in stock v2.0.2): ${HINT}`);
  }
}
