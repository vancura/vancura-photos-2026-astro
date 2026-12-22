import { afterEach, expect, test, vi } from 'vitest';
import { sitePaths } from '../../src/content/load';

afterEach(() => vi.unstubAllEnvs());

test('sitePaths honours SITE_CONTENT_DIR', () => {
    vi.stubEnv('SITE_CONTENT_DIR', '/tmp/site');

    expect(sitePaths()).toEqual({
        photosDir: '/tmp/site/photos',
        manifestPath: '/tmp/site/manifest.json',
        albumsPath: '/tmp/site/albums.yaml',
    });
});
