import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, expect, test, vi } from 'vitest';
import { run } from '../../scripts/process';
import { prune } from '../../scripts/process/prune';
import type { renderPhoto } from '../../scripts/process/render';
import type { ListableStore } from '../../scripts/process/upload';
import type { Manifest } from '../../src/content/schema';

vi.mock('../../scripts/process/ultrahdr', () => ({ assertUltrahdrHealthy: async () => {} }));

const made: string[] = [];

afterEach(async () => {
    await Promise.all(made.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

async function setup(slugs: string[]) {
    const root = await mkdtemp(join(tmpdir(), 'run-'));

    made.push(root);

    const photosDir = join(root, 'photos');

    for (const slug of slugs) {
        await addPhoto(photosDir, slug);
    }

    return { photosDir, manifestPath: join(root, 'manifest.json'), outDir: join(root, 'out') };
}

async function addPhoto(photosDir: string, slug: string, extra = '') {
    await mkdir(join(photosDir, slug), { recursive: true });

    await sharp({ create: { width: 8, height: 8, channels: 3, background: '#888' } })
        .jpeg()
        .toFile(join(photosDir, slug, 'sdr.jpg'));

    await writeFile(join(photosDir, slug, 'photo.yaml'), `title: ${slug}\ndate: 2024-03-02\nalt: x\n${extra}`);
}

const fakeRender =
    (calls: string[]): typeof renderPhoto =>
    async (source) => {
        calls.push(source.slug);

        const files = [
            { name: `${source.slug}-480-aaaaaaaa.jpg`, width: 480 as const, bytes: Buffer.from('480') },
            { name: `${source.slug}-og-bbbbbbbb.jpg`, width: 'og' as const, bytes: Buffer.from('og') },
        ];

        return { files, width: 480, height: 320, thumbhash: 'th' };
    };

function fakeStore(log: string[], manifestPath?: string): ListableStore & { removed: string[]; bucket: Set<string> } {
    const removed: string[] = [];
    const bucket = new Set<string>();

    return {
        removed,
        bucket,
        async put(name) {
            log.push(`put ${name}`);
            bucket.add(name);
        },
        async list() {
            return [...bucket];
        },
        async remove(names) {
            log.push(
                manifestPath
                    ? `remove (manifest has ${JSON.parse(await readFile(manifestPath, 'utf8')).photos.length})`
                    : 'remove',
            );
            removed.push(...names);
        },
    };
}

test('unchanged input is skipped', async () => {
    const o = await setup(['a']);
    const log: string[] = [];
    const calls: string[] = [];
    const store = fakeStore(log);

    await run({ ...o, store, render: fakeRender(calls) });

    expect(log.filter((l) => l.startsWith('put'))).toHaveLength(2);

    await run({ ...o, store, render: fakeRender(calls) });

    expect(calls).toEqual(['a']);
    expect(log.filter((l) => l.startsWith('put'))).toHaveLength(2);

    const manifest = JSON.parse(await readFile(o.manifestPath, 'utf8')) as Manifest;

    expect(manifest.photos.map((p) => p.slug)).toEqual(['a']);
});

test('changed focus re-renders and the old files stay in the store', async () => {
    const o = await setup(['a']);
    const log: string[] = [];
    const store = fakeStore(log, o.manifestPath);

    await run({ ...o, store, render: fakeRender([]) });

    // new render output with different file names
    const render2: typeof renderPhoto = async (source) => {
        const r = await fakeRender([])(source, {} as never);

        return {
            ...r,
            files: r.files.map((f) => ({
                ...f,
                name: f.name.replace('aaaaaaaa', 'cccccccc').replace('bbbbbbbb', 'dddddddd'),
            })),
        };
    };

    await writeFile(join(o.photosDir, 'a', 'photo.yaml'), 'title: a\ndate: 2024-03-02\nalt: x\nfocus: [0.2, 0.2]\n');

    log.length = 0;

    await run({ ...o, store, render: render2 });

    expect(log).toEqual(['put a-480-cccccccc.jpg', 'put a-og-dddddddd.jpg']);
    expect(store.removed).toEqual([]);
});

test('marking a photo draft drops its entry and leaves its files for prune', async () => {
    const o = await setup(['a', 'b']);
    const store = fakeStore([]);

    await run({ ...o, store, render: fakeRender([]) });
    await writeFile(join(o.photosDir, 'b', 'photo.yaml'), 'title: b\ndate: 2024-03-02\nalt: x\ndraft: true\n');
    await run({ ...o, store, render: fakeRender([]) });

    const manifest = JSON.parse(await readFile(o.manifestPath, 'utf8')) as Manifest;

    expect(manifest.photos.map((p) => p.slug)).toEqual(['a']);
    expect(store.removed).toEqual([]);
});

test('no store writes out dir and a preview manifest, not the repo manifest', async () => {
    const o = await setup(['a']);

    await run({ ...o, store: null, render: fakeRender([]) });

    expect(await readFile(join(o.outDir, 'a', 'a-480-aaaaaaaa.jpg'), 'utf8')).toBe('480');
    expect((JSON.parse(await readFile(join(o.outDir, 'manifest.json'), 'utf8')) as Manifest).photos).toHaveLength(1);

    await expect(readFile(o.manifestPath)).rejects.toThrow();
});

test('a no-upload run followed by a real run uploads the files', async () => {
    const o = await setup(['a']);
    await run({ ...o, store: null, render: fakeRender([]) });

    const log: string[] = [];

    await run({ ...o, store: fakeStore(log), render: fakeRender([]) });

    expect(log.filter((l) => l.startsWith('put'))).toHaveLength(2);
});

test('scan errors stop the run before anything else', async () => {
    const o = await setup(['a']);

    await addPhoto(o.photosDir, 'Bad_Slug');

    const calls: string[] = [];

    await expect(run({ ...o, store: null, render: fakeRender(calls) })).rejects.toThrow(/Bad_Slug/);

    expect(calls).toEqual([]);
});

test('invalid photo.yaml names the slug and stops before upload', async () => {
    const o = await setup(['a', 'b']);

    await writeFile(join(o.photosDir, 'b', 'photo.yaml'), 'title: b\n');

    const log: string[] = [];

    await expect(run({ ...o, store: fakeStore(log), render: fakeRender([]) })).rejects.toThrow(/^b:/);

    expect(log).toEqual([]);
});

test('a render failure names the slug and writes no manifest', async () => {
    const o = await setup(['a']);
    const boom: typeof renderPhoto = async () => {
        throw new Error('encoder died');
    };

    await expect(run({ ...o, store: null, render: boom })).rejects.toThrow(/^a: encoder died/);
    await expect(readFile(o.manifestPath)).rejects.toThrow();
});

test('a non-default image origin with a store is rejected before any upload', async () => {
    vi.stubEnv('IMAGE_ORIGIN', 'http://192.168.1.5:4401/');
    vi.resetModules();

    try {
        const { run: runLan } = await import('../../scripts/process/index');
        const o = await setup(['a']);
        const log: string[] = [];

        await expect(runLan({ ...o, store: fakeStore(log), render: fakeRender([]) })).rejects.toThrow(/--no-upload/);

        expect(log).toEqual([]);
    } finally {
        vi.unstubAllEnvs();
    }
});

test('a real run refuses a non-draft photo with empty alt before rendering or uploading', async () => {
    const o = await setup(['a', 'b']);

    await writeFile(join(o.photosDir, 'b', 'photo.yaml'), 'title: b\ndate: 2024-03-02\nalt: "  "\n');

    const log: string[] = [];
    const calls: string[] = [];

    await expect(run({ ...o, store: fakeStore(log), render: fakeRender(calls) })).rejects.toThrow(
        /^b: alt text is empty/,
    );

    expect(log).toEqual([]);
    expect(calls).toEqual([]);
});

test('--no-upload and drafts accept empty alt', async () => {
    const o = await setup(['a', 'b']);

    await writeFile(join(o.photosDir, 'a', 'photo.yaml'), 'title: a\ndate: 2024-03-02\nalt: ""\n');
    await run({ ...o, store: null, render: fakeRender([]) });
    await writeFile(join(o.photosDir, 'a', 'photo.yaml'), 'title: a\ndate: 2024-03-02\nalt: ""\ndraft: true\n');
    await run({ ...o, store: fakeStore([]), render: fakeRender([]) });
});

test('an unchanged photo whose files are missing from the store is rendered and uploaded again', async () => {
    const o = await setup(['a', 'b']);
    const log: string[] = [];
    const calls: string[] = [];
    const store = fakeStore(log);

    await run({ ...o, store, render: fakeRender(calls) });

    store.bucket.delete('a-og-bbbbbbbb.jpg');
    log.length = 0;

    await run({ ...o, store, render: fakeRender(calls) });

    expect(calls).toEqual(['a', 'b', 'a']);
    expect(log).toEqual(['put a-480-aaaaaaaa.jpg', 'put a-og-bbbbbbbb.jpg']);

    const manifest = JSON.parse(await readFile(o.manifestPath, 'utf8')) as Manifest;

    expect(manifest.photos.map((p) => p.slug)).toEqual(['a', 'b']);
});

test('a failing bucket listing stops the run before any upload', async () => {
    const o = await setup(['a']);
    const log: string[] = [];
    const store = fakeStore(log);

    await run({ ...o, store, render: fakeRender([]) });

    log.length = 0;
    store.list = async () => {
        throw new Error('R2 list failed');
    };

    await expect(run({ ...o, store, render: fakeRender([]) })).rejects.toThrow(/R2 list failed/);

    expect(log).toEqual([]);
});

test('photos render at the same time and are uploaded one by one, in order', async () => {
    const o = await setup(['a', 'b']);
    const log: string[] = [];
    const calls: string[] = [];

    let bStarted = () => {};

    const waitForB = new Promise<void>((resolve) => {
        bStarted = resolve;
    });

    // a finishes only once b has started, so rendering one by one would never end
    const render: typeof renderPhoto = async (source, meta) => {
        if (source.slug === 'a') {
            await waitForB;
        } else {
            bStarted();
        }

        return fakeRender(calls)(source, meta);
    };

    await run({ ...o, store: fakeStore(log), render });

    expect(log).toEqual([
        'put a-480-aaaaaaaa.jpg',
        'put a-og-bbbbbbbb.jpg',
        'put b-480-aaaaaaaa.jpg',
        'put b-og-bbbbbbbb.jpg',
    ]);
});

test('failed photos among several are all reported, before any upload and without a manifest', async () => {
    const o = await setup(['a', 'b', 'c', 'd']);
    const log: string[] = [];

    const render: typeof renderPhoto = async (source, meta) => {
        if (source.slug === 'b' || source.slug === 'd') {
            throw new Error('encoder died');
        }

        return fakeRender([])(source, meta);
    };

    await expect(run({ ...o, store: fakeStore(log), render })).rejects.toThrow(/^b: encoder died\nd: encoder died$/);
    await expect(readFile(o.manifestPath)).rejects.toThrow();

    expect(log).toEqual([]);
});

test('an error that already starts with the photo name does not get it twice', async () => {
    const o = await setup(['a']);

    const render: typeof renderPhoto = async () => {
        throw new Error('a: sdr.jpg is not tagged Display P3');
    };

    await expect(run({ ...o, store: null, render })).rejects.toThrow(/^a: sdr\.jpg is not tagged Display P3$/);
});

test('grid thumbnails are uploaded, listed apart from the sources, and survive a prune', async () => {
    const o = await setup(['a']);
    const store = fakeStore([]);

    const render: typeof renderPhoto = async (source) => ({
        ...(await fakeRender([])(source, {} as never)),
        thumbs: [{ name: 'a-480-eeeeeeee.avif', width: 480, bytes: Buffer.from('thumb') }],
    });

    await run({ ...o, store, render });

    const manifest = JSON.parse(await readFile(o.manifestPath, 'utf8')) as Manifest;

    expect(manifest.photos[0]?.sources.map((s) => s.url)).toEqual(['https://img.vancura.photos/a-480-aaaaaaaa.jpg']);
    expect(manifest.photos[0]?.thumbs).toEqual([{ w: 480, url: 'https://img.vancura.photos/a-480-eeeeeeee.avif' }]);

    expect(store.bucket).toContain('a-480-eeeeeeee.avif');
    expect(await prune(store, o.manifestPath)).toEqual([]);
});

test('the feed image is uploaded, listed in the manifest, and survives a prune', async () => {
    const o = await setup(['a']);
    const store = fakeStore([]);

    const render: typeof renderPhoto = async (source) => ({
        ...(await fakeRender([])(source, {} as never)),
        feed: { name: 'a-1600-ffffffff.jpg', width: 1600, bytes: Buffer.from('feed') },
    });

    await run({ ...o, store, render });

    const manifest = JSON.parse(await readFile(o.manifestPath, 'utf8')) as Manifest;

    expect(manifest.photos[0]?.feed).toBe('https://img.vancura.photos/a-1600-ffffffff.jpg');
    expect(store.bucket).toContain('a-1600-ffffffff.jpg');
    expect(await prune(store, o.manifestPath)).toEqual([]);
});
