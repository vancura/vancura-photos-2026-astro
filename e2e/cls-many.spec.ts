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

test('only the first grid image is fetched at high priority', async ({ page }) => {
    await page.goto('/photos');
    await expect(page.locator('.grid img').nth(0)).toHaveAttribute('fetchpriority', 'high');
    await expect(page.locator('.grid img').nth(1)).not.toHaveAttribute('fetchpriority', /.*/);
});
