import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// `astro dev` on its own copy of the fixtures (playwright.config.ts), which the first test changes.
const CONTENT = '.out/e2e-dev';

test.use({ baseURL: 'http://localhost:4397' });
test.describe.configure({ mode: 'default' }); // one after another: the first test changes the site under the second

test('a photo added while the dev server runs gets its own page', async ({ request }) => {
    expect((await request.get('/photos/harbour-dusk')).status()).toBe(200); // Astro caches the photo list here
    expect((await request.get('/photos/added-later')).status()).toBe(404);

    const manifest = JSON.parse(readFileSync(`${CONTENT}/manifest.json`, 'utf8'));
    const photos = [...manifest.photos, { ...manifest.photos[0], slug: 'added-later' }];

    cpSync(`${CONTENT}/photos/harbour-dusk`, `${CONTENT}/photos/added-later`, { recursive: true });
    writeFileSync(`${CONTENT}/manifest.json`, JSON.stringify({ ...manifest, photos }));

    await expect.poll(async () => (await request.get('/photos/added-later')).status()).toBe(200);
});

test('the dev server redirects a trailing slash, as the live site does', async ({ page, request }) => {
    for (const [from, to] of [
        ['/photos/', '/photos'],
        ['/photos/harbour-dusk/?a=1', '/photos/harbour-dusk?a=1'],
    ] as const) {
        const res = await request.get(from, { maxRedirects: 0 });

        expect(res.status()).toBe(307);
        expect(res.headers()['location']).toBe(to);
    }

    const res = await page.goto('/nope/');

    expect(res?.status()).toBe(404);

    await expect(page.getByRole('heading', { name: 'Not found' })).toBeVisible(); // our 404 page, not Astro's
});
