import { rename, rm, writeFile } from 'node:fs/promises';

/** Write to `<target>.tmp`, then rename over the target, so a crash never leaves a truncated file. */
export async function writeFileAtomic(target: string, data: string): Promise<void> {
    const tmp = `${target}.tmp`; // fixed name: a killed run's leftover is overwritten by the next one
    try {
        await writeFile(tmp, data);
        await rename(tmp, target);
    } catch (e) {
        await rm(tmp, { force: true }).catch(() => undefined); // a failed cleanup must not hide the original error
        throw e;
    }
}
