import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { scanPhotos } from '../../scripts/process/scan';

const made: string[] = [];

afterEach(async () => {
    await Promise.all(made.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

async function makePhotos(layout: Record<string, string[]>): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), 'scan-'));

    made.push(dir);

    for (const [slug, files] of Object.entries(layout)) {
        await mkdir(join(dir, slug));

        for (const f of files) {
            await writeFile(join(dir, slug, f), 'x');
        }
    }

    return dir;
}

test('ignores Finder and Lightroom leftovers', async () => {
    const dir = await makePhotos({
        'a-photo': ['hdr.png', 'sdr.tif', '.DS_Store', 'sdr.tif.xmp', 'Icon\r', 'photo.yaml'],
    });

    const { sources, errors } = await scanPhotos(dir);

    expect(errors).toEqual([]);
    expect(sources).toMatchObject([{ slug: 'a-photo', kind: 'hdr' }]);
});

test('hdr without sdr is an error naming the folder', async () => {
    const { errors } = await scanPhotos(await makePhotos({ 'lonely-hdr': ['hdr.png'] }));

    expect(errors.join()).toMatch(/lonely-hdr/);
});

test('sdr-only folder is valid (tif or jpg)', async () => {
    const { sources, errors } = await scanPhotos(await makePhotos({ 'c1-shot': ['sdr.jpg'], 'tif-shot': ['sdr.tif'] }));

    expect(errors).toEqual([]);
    expect(sources).toMatchObject([
        { slug: 'c1-shot', kind: 'sdr' },
        { slug: 'tif-shot', kind: 'sdr' },
    ]);
});

test('sdr.tif plus sdr.jpg, unknown files and bad slugs are errors', async () => {
    const dir = await makePhotos({
        both: ['sdr.tif', 'sdr.jpg'],
        unknown: ['sdr.tif', 'extra.png'],
        Bad_Slug: ['sdr.tif'],
        empty: [],
    });

    const { sources, errors } = await scanPhotos(dir);

    expect(sources).toEqual([]);
    expect(errors).toHaveLength(4);

    for (const slug of ['both', 'unknown', 'Bad_Slug', 'empty']) {
        expect(errors.join('\n')).toContain(slug);
    }
});
