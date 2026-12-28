import { expect, test } from '@playwright/test';
import sharp from 'sharp';

// 24 photos, ratios 0.5-10 (see e2e/support/many-fixture.mjs), served by the second web server.
test.use({ baseURL: 'http://localhost:4398' });

test.beforeEach(async ({ page }) => {
    await page.route('https://img.vancura.photos/**', async (route) => {
        const body = await sharp({ create: { width: 48, height: 32, channels: 3, background: '#668' } })
            .jpeg()
            .toBuffer();

        return route.fulfill({ contentType: 'image/jpeg', body });
    });
});

for (const [width, height] of [
    [1280, 800],
    [390, 844],
] as const) {
    test(`layout shift on /photos with 24 mixed-ratio photos at ${width}x${height}`, async ({ page }, info) => {
        await page.setViewportSize({ width, height });

        await page.route('**/_astro/*.js', async (route) => {
            await new Promise((r) => setTimeout(r, 300)); // slow script: the static grid paints first
            await route.continue();
        });

        await page.addInitScript(() => {
            const shift = { sum: 0 };

            Object.assign(window, { shift });

            new PerformanceObserver((list) => {
                for (const e of list.getEntries()) {
                    shift.sum += (e as PerformanceEntry & { value: number }).value;
                }
            }).observe({ type: 'layout-shift', buffered: true });
        });

        await page.goto('/photos');
        await expect(page.locator('[data-layout=justified] > a')).toHaveCount(24);
        await page.waitForFunction(() => [...document.images].every((i) => i.complete));
        await page.waitForTimeout(100);
        const sum = await page.evaluate(() => (window as unknown as { shift: { sum: number } }).shift.sum);

        console.log(`CLS ${width}x${height}: ${sum}`);

        info.annotations.push({ type: 'cls', description: String(sum) });

        expect(sum).toBeLessThan(0.1);
    });
}

test('the static grid is visible with JavaScript off', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, baseURL: 'http://localhost:4398' });
    const page = await context.newPage();

    await page.goto('/photos');
    await expect(page.locator('main.grid')).toHaveCSS('visibility', 'visible');
    await context.close();
});

test('the grid is hidden before the client lays it out and visible within 1 s', async ({ page }) => {
    await page.route('**/_astro/*.js', async (route) => {
        await new Promise((r) => setTimeout(r, 500));
        await route.continue();
    });

    const images: string[] = [];

    page.on('request', (r) => {
        if (r.url().startsWith('https://img.vancura.photos/')) {
            images.push(r.url());
        }
    });

    await page.goto('/photos', { waitUntil: 'commit' });
    await expect(page.locator('main.grid')).toHaveCSS('visibility', 'hidden');
    await expect.poll(() => images.length, { timeout: 400 }).toBeGreaterThan(0); // eager images load before the script

    await expect(page.locator('main.grid[data-layout=justified]')).toHaveCSS('visibility', 'visible', {
        timeout: 1000,
    });
});

test('only the widest of the first grid images is fetched at high priority', async ({ page }) => {
    await page.goto('/photos');
    await expect(page.locator('.grid img[fetchpriority]')).toHaveCount(1);
    await expect(page.locator('.grid a[href="/photos/many-23"] img')).toHaveAttribute('fetchpriority', 'high'); // 8:1
});

test('the page of the grid carries no placeholder images, the client draws them', async ({ page }) => {
    const res = await page.goto('/photos');

    expect(await res?.text()).not.toContain('data:image');

    for (const tile of await page.locator('.grid a').all()) {
        await expect(tile).toHaveCSS('background-image', /^url\("data:image\/png/);
    }
});

for (const when of ['before', 'after'] as const) {
    test(`a first photo that arrives ${when} the layout loads again only if it is too small for its tile`, async ({
        page,
    }) => {
        const slow = when === 'after' ? 'https://img.vancura.photos/**' : '**/_astro/*.js';

        await page.route(slow, async (route) => {
            await new Promise((r) => setTimeout(r, 500));
            await route.fallback();
        });

        const widths: Record<string, string[]> = {};

        page.on('request', (r) => {
            const [, slug, width] = r.url().match(/\/(many-\d+)-(\d+)-/) ?? [];

            if (slug && width) {
                widths[slug] = [...(widths[slug] ?? []), width];
            }
        });

        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto('/photos');
        await expect(page.locator('main.grid[data-layout=justified]')).toBeVisible();
        await expect.poll(() => widths['many-22']).toEqual(['480', '960']); // 480 px is 70% of what it needs
        await page.waitForLoadState('networkidle');

        expect(widths['many-20']).toEqual(['480']); // 90%
    });
}

test('a photo with no file sharp enough for its tile does not load in a loop', async ({ page }) => {
    // Leave the widest photo no file above 960 px, for a tile of 1321 px.
    await page.route('**/photos', async (route) => {
        const res = await route.fetch();
        const body = (await res.text()).replace(/(many-23-960-\S+ 960w)[^"]*/, '$1');

        await route.fulfill({ response: res, body });
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/photos', { timeout: 5000 }); // in a loop, the page never finishes loading

    const img = page.locator('.grid a[href="/photos/many-23"] img');

    await expect(img).toHaveAttribute('sizes', '1321px');
    expect(await img.evaluate((i: HTMLImageElement) => i.currentSrc)).toContain('many-23-960-');
});
