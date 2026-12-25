import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeFileAtomic } from '../../scripts/process/atomic';

describe('writeFileAtomic', () => {
    let dir: string;

    beforeEach(async () => {
        dir = await mkdtemp(join(tmpdir(), 'atomic-'));
    });

    afterEach(() => rm(dir, { recursive: true, force: true }));

    it('replaces the target and leaves no temp file', async () => {
        const target = join(dir, 'manifest.json');

        await writeFile(target, 'old');
        await writeFileAtomic(target, 'new');

        expect(await readFile(target, 'utf8')).toBe('new');
        expect(await readdir(dir)).toEqual(['manifest.json']);
    });

    it('keeps the old target and removes the temp file when the rename fails', async () => {
        const target = join(dir, 'manifest.json');

        await writeFile(target, 'old');

        // a rename of a file onto a non-empty directory fails
        const blocked = join(dir, 'blocked');

        await mkdir(join(blocked, 'inner'), { recursive: true });
        await expect(writeFileAtomic(blocked, 'new')).rejects.toThrow();

        expect(await readFile(target, 'utf8')).toBe('old');
        expect(await readdir(dir)).toEqual(['blocked', 'manifest.json']);
    });

    it('keeps the old target when the temp write fails', async () => {
        const target = join(dir, 'manifest.json');

        await writeFile(target, 'old');
        await mkdir(`${target}.tmp`); // a directory in the way makes the write fail
        await expect(writeFileAtomic(target, 'new')).rejects.toThrow();

        expect(await readFile(target, 'utf8')).toBe('old');
    });
});
