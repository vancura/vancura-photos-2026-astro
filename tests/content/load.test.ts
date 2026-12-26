import { expect, test } from 'vitest';
import { loadSite } from '../../src/content/load';
import { fixturePaths } from '../helpers';

test('drops drafts, sorts by date desc then slug asc', async () => {
    const { photos } = await loadSite(fixturePaths('ok'));

    expect(photos.map((p) => p.slug)).toEqual(['newest', 'a-photo', 'b-photo']);
});

test('empty alt on a published photo fails naming the slug', async () => {
    await expect(loadSite(fixturePaths('empty-alt'))).rejects.toThrow(/no-alt/);
});

test('published photo missing from manifest fails', async () => {
    await expect(loadSite(fixturePaths('not-processed'))).rejects.toThrow(/unprocessed/);
});

test('folder name with uppercase or spaces fails', async () => {
    await expect(loadSite(fixturePaths('bad-slug'))).rejects.toThrow(/Bad Slug/);
});

test('album referencing a draft fails', async () => {
    await expect(loadSite(fixturePaths('album-draft'))).rejects.toThrow(/c-draft/);
});

test('malformed photo.yaml names its file', async () => {
    await expect(loadSite(fixturePaths('bad-yaml'))).rejects.toThrow(/broken.photo\.yaml/);
});

test('malformed manifest.json names its file', async () => {
    await expect(loadSite(fixturePaths('bad-json'))).rejects.toThrow(/bad-json.manifest\.json/);
});

test('missing photos dir names the path', async () => {
    const paths = { ...fixturePaths('ok'), photosDir: `${fixturePaths('ok').photosDir}-missing` };

    await expect(loadSite(paths)).rejects.toThrow(/photos-missing/);
});

test('photos without a date come last, by slug', async () => {
    const { photos } = await loadSite(fixturePaths('undated'));

    expect(photos.map((p) => p.slug)).toEqual(['dated', 'a-undated', 'b-undated']);
});
