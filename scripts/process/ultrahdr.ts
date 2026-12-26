import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { access, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { SMALL_ULTRAHDR_FLAGS } from './config';
import { encoderFlags, type GainMapScaling } from './scaling';

const run = promisify(execFile);
const HINT =
    'run scripts/build-ultrahdr.sh (or set ULTRAHDR_APP to a patched ultrahdr_app, see docs/spikes/pipeline.md)';

/**
 * Path of the ultrahdr_app encoder: ULTRAHDR_APP if set, else the one built into tools/. Throws with build instructions
 * if it is not there.
 */
async function binary(): Promise<string> {
    const bin =
        process.env['ULTRAHDR_APP'] ??
        fileURLToPath(new URL('../../tools/libultrahdr/bin/ultrahdr_app', import.meta.url));

    try {
        await access(bin);
    } catch {
        throw new Error(`ultrahdr_app not found at ${bin}: ${HINT}`);
    }

    return bin;
}

const STOP_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;

/**
 * hdr: RGBA1010102 PQ P3; sdr: RGBA8888 P3 (alpha 255), both width x height; `small` picks the lighter settings.
 * Returns the gain-map JPEG.
 */
export async function encodeGainMap(input: {
    hdr: Buffer;
    sdr: Uint8Array;
    width: number;
    height: number;
    scaling: GainMapScaling;
    small?: boolean;
}): Promise<Buffer> {
    const bin = await binary();

    let dir: string | undefined;

    // a signal ends the process without running the finally below: remove the folder, then let the signal do its work
    const stop = (signal: NodeJS.Signals) => {
        if (dir) {
            rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
        }

        process.kill(process.pid, signal);
    };

    for (const s of STOP_SIGNALS) {
        process.once(s, stop);
    }

    try {
        // sync, and only once `stop` is listening: a signal can never find a folder that `stop` does not know
        const folder = mkdtempSync(join(tmpdir(), 'uhdr-'));

        dir = folder;

        const [hdrPath, sdrPath, outPath] = ['hdr.raw', 'sdr.raw', 'out.jpg'].map((n) => join(folder, n)) as [
            string,
            string,
            string,
        ];

        await Promise.all([writeFile(hdrPath, input.hdr), writeFile(sdrPath, input.sdr)]);

        const args = [
            ...encoderFlags(input.scaling),
            ...(input.small ? SMALL_ULTRAHDR_FLAGS : []),
            '-p',
            hdrPath,
            '-y',
            sdrPath,
            '-w',
            String(input.width),
            '-h',
            String(input.height),
            '-z',
            outPath,
        ];

        try {
            await run(bin, args, { maxBuffer: 64 * 1024 * 1024 });
        } catch (e) {
            const stderr = e instanceof Error && 'stderr' in e ? String(e.stderr) : '';
            throw new Error(`ultrahdr_app failed (${input.width}x${input.height}): ${stderr || String(e)}`, {
                cause: e,
            });
        }

        return await readFile(outPath);
    } finally {
        if (dir) {
            await rm(dir, { recursive: true, force: true });
        }

        for (const s of STOP_SIGNALS) {
            process.off(s, stop);
        }
    }
}

const PROBE_PEAK = 5898; // any peak below 10000 works: the self-test also checks it reaches the metadata
const OFFSET_1_64 = 1 / 64;

/**
 * Fails if the binary lacks the NEON wide-gamut colour fix (stock v2.0.2 returns red 245) or the 1/64 offsets patch
 * (stock writes OffsetSDR 1e-7). Returns a fingerprint of the encoder (sha256 of the probe JPEG) for the re-render
 * key: unlike a hash of the binary it also covers Homebrew's libjpeg-turbo, which is linked dynamically.
 * shortcut: a 64x64 flat patch misses an encoder change that shows only on larger or detailed images, bump
 * PIPELINE_VERSION for one of those. Call once per run.
 */
export async function assertUltrahdrHealthy(): Promise<string> {
    const size = 64;
    const sdr = new Uint8Array(size * size * 4);
    const hdr = Buffer.alloc(size * size * 4);

    for (let i = 0; i < size * size; i++) {
        sdr.set([255, 0, 0, 255], i * 4);
        hdr.writeUInt32LE(((1023 & 0x3ff) | (3 * 2 ** 30)) >>> 0, i * 4); // HDR red at PQ code 1023
    }

    const jpg = await encodeGainMap({ hdr, sdr, width: size, height: size, scaling: { peak: PROBE_PEAK, kmin: 0.25 } });
    const { data } = await sharp(jpg).keepIccProfile().raw().toBuffer({ resolveWithObject: true });
    const red = data[0] ?? 0;

    if (red < 250) {
        throw new Error(
            `ultrahdr_app self-test failed: P3 red decoded as ${red}, expected >= 250 (colour bug in stock v2.0.2): ${HINT}`,
        );
    }

    const offset = Number(/hdrgm:OffsetSDR="([^"]+)"/.exec(jpg.toString('latin1'))?.[1]);

    if (!(Math.abs(offset - OFFSET_1_64) < 1e-6)) {
        throw new Error(
            `ultrahdr_app self-test failed: OffsetSDR is ${offset}, expected ${OFFSET_1_64} (binary lacks scripts/patches/offsets-1-64.patch): ${HINT}`,
        );
    }

    return createHash('sha256').update(jpg).digest('hex');
}
