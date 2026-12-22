import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { assertRealSite, prune } from '../../scripts/process/prune';
import type { ListableStore } from '../../scripts/process/upload';

const made: string[] = [];

afterEach(async () => {
    await Promise.all(made.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

async function manifestWith(content: string): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), 'prune-'));

    made.push(dir);

    const file = join(dir, 'manifest.json');

    await writeFile(file, content);

    return file;
}

const manifest = JSON.stringify({
    version: 1,
    photos: [
        {
            slug: 'a',
            width: 1,
            height: 1,
            hdr: false,
            thumbhash: '',
            sources: [{ w: 480, url: 'https://img.vancura.photos/a-480-1.jpg' }],
            og: 'https://img.vancura.photos/a-og-1.jpg',
            inputHash: 'x',
        },
    ],
});

function store(keys: string[]): ListableStore & { removed: string[] } {
    const removed: string[] = [];

    return {
        removed,
        list: async () => keys,
        put: async () => {},
        remove: async (names) => {
            removed.push(...names);
        },
    };
}

test('deletes only objects the manifest does not reference', async () => {
    const s = store(['a-480-1.jpg', 'a-og-1.jpg', 'a-480-0.jpg', 'gone-og-9.jpg']);

    expect(await prune(s, await manifestWith(manifest))).toEqual(['a-480-0.jpg', 'gone-og-9.jpg']);
    expect(s.removed).toEqual(['a-480-0.jpg', 'gone-og-9.jpg']);
});

test('deletes nothing when everything is referenced', async () => {
    const s = store(['a-480-1.jpg', 'a-og-1.jpg']);

    await prune(s, await manifestWith(manifest));

    expect(s.removed).toEqual([]);
});

test.each([
    ['an empty manifest', JSON.stringify({ version: 1, photos: [] }), /no photos/],
    ['an unreadable manifest', '{nope', /cannot read manifest/],
    ['a manifest of the wrong shape', '{"version":2}', /cannot read manifest/],
])('refuses %s and deletes nothing', async (_, content, message) => {
    const s = store(['a-480-1.jpg']);

    await expect(prune(s, await manifestWith(content))).rejects.toThrow(message);

    expect(s.removed).toEqual([]);
});

test('refuses a missing manifest', async () => {
    const s = store(['a-480-1.jpg']);

    await expect(prune(s, join(tmpdir(), 'no-such-dir', 'manifest.json'))).rejects.toThrow(/cannot read manifest/);

    expect(s.removed).toEqual([]);
});

test('assertRealSite refuses when a test-content variable is set', () => {
    expect(() => assertRealSite({})).not.toThrow();
    expect(() => assertRealSite({ SITE_CONTENT_DIR: 'tests/fixtures/e2e' })).toThrow(/SITE_CONTENT_DIR/);
    expect(() => assertRealSite({ SITE_OUT_DIR: '.out/x' })).toThrow(/SITE_OUT_DIR/);
});
