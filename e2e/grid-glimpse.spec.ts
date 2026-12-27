import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import sharp from 'sharp';

const PAST_GLIMPSE_MS = 3000; // the wait and the whole movement, with time to spare

test.beforeEach(async ({ page }) => {
    await page.route('https://img.vancura.photos/**', (route) => route.abort());

    // The furthest down the photo has been, and whether the grid and its header were inert then.
    await page.addInitScript(() => {
        const watch = (): void => {
            const photo = document.querySelector('main[data-view=photo]');
            const behind = [...document.querySelectorAll<HTMLElement>('.grid-header, main[data-view=grid]')];
            const top = photo?.getBoundingClientRect().top ?? 0;

            if (top > Number(document.documentElement.dataset['lowest'] ?? 0)) {
                document.documentElement.dataset['lowest'] = String(top);
                document.documentElement.dataset['behind'] =
                    behind.length === 2 && behind.every((el) => el.inert) ? 'inert' : 'live';
            }

            requestAnimationFrame(watch);
        };

        requestAnimationFrame(watch);
    });
});

const viewer = (page: Page) => page.locator('main[data-view=photo][data-mode]');
const lowest = (page: Page) => page.evaluate(() => Number(document.documentElement.dataset['lowest'] ?? 0));

for (const path of ['/', '/photos/harbour-dusk']) {
    test(`${path} gives one glimpse of the grid behind the photo`, async ({ page }) => {
        await page.goto(path);
        await expect.poll(() => lowest(page)).toBeGreaterThan(100);
        await expect(page.locator('html')).not.toHaveAttribute('data-peek');

        const { behind, lowest: deepest } = await page.evaluate(() => ({ ...document.documentElement.dataset }));

        expect(behind).toBe('inert');
        expect(Number(deepest)).toBeLessThan(page.viewportSize()?.height ?? 0);
        expect(await viewer(page).evaluate((el) => el.getBoundingClientRect().top)).toBe(0);

        await expect(page).toHaveURL(path);

        await page.evaluate(() => delete document.documentElement.dataset['lowest']);
        await page.waitForTimeout(PAST_GLIMPSE_MS);

        expect(await lowest(page)).toBe(0);
    });
}

for (const [name, act] of [
    ['a key', (page: Page) => page.keyboard.press('i')],
    ['a click', (page: Page) => page.mouse.click(640, 360)],
] as const) {
    test(`${name} before the glimpse calls it off`, async ({ page }) => {
        await page.goto('/');
        await expect(viewer(page)).toBeVisible();
        await act(page);
        await expect(page.locator('html')).not.toHaveAttribute('data-peek');
        await page.waitForTimeout(PAST_GLIMPSE_MS);

        expect(await lowest(page)).toBe(0);
    });
}

test('a press during the glimpse puts the photo back at once', async ({ page }) => {
    await page.goto('/');
    await expect.poll(() => lowest(page), { intervals: [20] }).toBeGreaterThan(0);
    await page.mouse.move(640, 500);
    await page.mouse.down();
    await expect(page.locator('html')).not.toHaveAttribute('data-peek');

    expect(await viewer(page).evaluate((el) => el.getBoundingClientRect().top)).toBe(0);
});

test('a link pressed during the glimpse stays under the pointer until it is released', async ({ page }) => {
    await page.goto('/');
    await expect.poll(() => lowest(page), { intervals: [20] }).toBeGreaterThan(0);

    // Pressed and released in the page itself, 100 ms apart: from here, the mouse would aim at where the link was.
    const moved = await viewer(page).evaluate(async (el) => {
        const link = el.querySelector('a[href="/photos"]');
        const send = (type: string) =>
            link?.dispatchEvent(new PointerEvent(type, { bubbles: true, isPrimary: true, pointerId: 1 }));

        send('pointerdown');

        const pressedAt = el.getBoundingClientRect().top;

        await new Promise((done) => setTimeout(done, 100));

        const by = el.getBoundingClientRect().top - pressedAt;

        send('pointerup');

        return { pressedAt, by };
    });

    expect(moved.pressedAt).toBeGreaterThan(0);
    expect(moved.by).toBe(0);

    await expect(page.locator('html')).not.toHaveAttribute('data-peek'); // and then the glimpse goes on to its end

    expect(await viewer(page).evaluate((el) => el.getBoundingClientRect().top)).toBe(0);
});

test('on a phone held sideways the glimpse still uncovers a good part of the first row', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-peek');
    await expect(page.locator('html')).not.toHaveAttribute('data-peek');

    const header = await page.locator('.grid-header').evaluate((el: HTMLElement) => el.offsetHeight);

    expect((await lowest(page)) - header).toBeGreaterThan(150); // the gradient on the photo darkens 60 px of it
});

test('the thumbnails behind the photo do not count as the largest paint of the page', async ({ page }) => {
    // Noise, as Chrome does not count an image with next to no detail.
    const noise = { type: 'gaussian', mean: 128, sigma: 50 } as const;
    const body = await sharp({ create: { width: 900, height: 600, channels: 3, background: '#000', noise } })
        .jpeg()
        .toBuffer();

    await page.route('https://img.vancura.photos/**', (route) => route.fulfill({ contentType: 'image/jpeg', body }));

    await page.addInitScript(() => {
        new PerformanceObserver((list) => {
            for (const e of list.getEntries()) {
                const view = (e as PerformanceEntry & { element?: Element }).element?.closest('main')?.dataset['view'];

                document.documentElement.dataset['largest'] = view ?? 'none';
            }
        }).observe({ type: 'largest-contentful-paint', buffered: true });
    });

    await page.goto('/');
    await expect.poll(() => lowest(page)).toBeGreaterThan(100);
    await expect(page.locator('html')).not.toHaveAttribute('data-peek');

    const thumbs = await page
        .locator('main[data-view=grid] a:not([data-later]) > img')
        .evaluateAll((els: HTMLImageElement[]) => els.map((img) => img.naturalWidth));

    expect(Math.min(...thumbs)).toBeGreaterThan(0);

    await expect(page.locator('html')).toHaveAttribute('data-largest', 'photo');
});

test('an arrow key during the glimpse goes to the next photo', async ({ page }) => {
    await page.goto('/');
    await expect.poll(() => lowest(page), { intervals: [20] }).toBeGreaterThan(0);
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL('/photos/ridge-pano');
    await expect(page.locator('html')).not.toHaveAttribute('data-peek');

    expect(await viewer(page).evaluate((el) => el.getBoundingClientRect().top)).toBe(0);
});

test('a tab opened in the background gives the glimpse once it is looked at', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(document, 'hidden', { value: true, configurable: true }));
    await page.goto('/');
    await expect(viewer(page)).toBeVisible();
    await page.waitForTimeout(PAST_GLIMPSE_MS);

    expect(await lowest(page)).toBe(0);

    await expect(page.locator('main[data-view=grid]')).toHaveCount(0);

    await page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { value: false });
        document.dispatchEvent(new Event('visibilitychange'));
    });

    await expect.poll(() => lowest(page)).toBeGreaterThan(100);
});

test('with reduced motion there is no glimpse, and the grid is not even built', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await expect(viewer(page)).toBeVisible();
    await page.waitForTimeout(PAST_GLIMPSE_MS);

    expect(await lowest(page)).toBe(0);

    await expect(page.locator('main[data-view=grid]')).toHaveCount(0);
});

test('a photo opened from the grid gives no glimpse', async ({ page }) => {
    await page.goto('/photos');
    await page.locator('main[data-view=grid] a').first().click();
    await expect(viewer(page)).toBeVisible();
    await page.waitForTimeout(PAST_GLIMPSE_MS);

    expect(await lowest(page)).toBe(0);
});

test.describe('with 24 photos', () => {
    test.use({ baseURL: 'http://localhost:4398' }); // the second web server, see playwright.config.ts

    /** The rows of the grid that have asked for their thumbnails, by how far down they are, and how many tiles have not. */
    const asked = (page: Page) =>
        page.locator('main[data-view=grid] > a').evaluateAll((tiles: HTMLElement[]) => {
            const done = tiles.filter((a) => a.querySelector('img')?.complete); // a failed image is complete too

            return { rows: [...new Set(done.map((a) => a.offsetTop))], left: tiles.length - done.length };
        });

    for (const [name, open] of [
        ['a drag down', (page: Page) => page.mouse.move(640, 300, { steps: 5 })],
        ['Esc', (page: Page) => page.keyboard.press('Escape')],
    ] as const) {
        test(`the glimpse loads two rows of thumbnails, and ${name} the rest`, async ({ page }) => {
            await page.goto('/');
            await expect.poll(() => lowest(page)).toBeGreaterThan(100);
            await expect(page.locator('html')).not.toHaveAttribute('data-peek');

            const { rows, left } = await asked(page);

            expect(rows).toHaveLength(2);
            expect(rows[0]).toBe(0);
            expect(left).toBeGreaterThan(0);

            await page.mouse.move(640, 200);
            await page.mouse.down();
            await open(page);
            await expect.poll(async () => (await asked(page)).left).toBe(0);
        });
    }

    for (const [what, slug] of [
        ['one', 'many-01'],
        ['the end of the row above', 'many-09'],
    ] as const) {
        test(`the glimpse loads a third row too where it uncovers ${what}`, async ({ page }) => {
            // The most tiles seen above the photo that were still waiting for their thumbnail.
            await page.addInitScript(() => {
                const watch = (): void => {
                    const top = document.querySelector('main[data-view=photo]')?.getBoundingClientRect().top ?? 0;

                    const blurry = [...document.querySelectorAll('main[data-view=grid] > a[data-later]')].filter(
                        (a) => {
                            const box = a.getBoundingClientRect();

                            return top > 1 && box.bottom > 0 && box.top < top;
                        },
                    );

                    const { dataset } = document.documentElement;

                    dataset['blurry'] = String(Math.max(blurry.length, Number(dataset['blurry'] ?? 0)));

                    requestAnimationFrame(watch);
                };

                requestAnimationFrame(watch);
            });

            await page.setViewportSize({ width: 390, height: 844 });
            await page.goto(`/photos/${slug}`);
            await expect.poll(() => lowest(page)).toBeGreaterThan(200);
            await expect(page.locator('html')).not.toHaveAttribute('data-peek');

            const { rows, left } = await asked(page);

            expect(rows).toHaveLength(3);
            expect(left).toBeGreaterThan(0);

            await expect(page.locator('html')).toHaveAttribute('data-blurry', '0');
        });
    }
});
