import { expect, test } from '@playwright/test';

// Classic scrollbars take space (headless Chromium hides them, and macOS defaults to overlay ones).
test.use({
    baseURL: 'http://localhost:4398',
    launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'], args: ['--disable-features=OverlayScrollbar'] },
    viewport: { width: 1280, height: 800 },
});

test('opening a photo does not re-lay out the hidden grid when the page scrollbar goes away', async ({ page }) => {
    await page.route('https://img.vancura.photos/**', (route) =>
        route.fulfill({
            contentType: 'image/svg+xml',
            body: '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="32"/>',
        }),
    );

    await page.goto('/photos');
    await expect(page.locator('[data-view="grid"][data-layout="justified"]')).toBeAttached();

    expect(await page.evaluate(() => innerWidth - document.documentElement.clientWidth)).toBeGreaterThan(0);

    const grid = () =>
        page.evaluate(() => {
            const g = document.querySelector<HTMLElement>('[data-view="grid"]');
            return { width: g?.clientWidth, height: g?.style.height, scrollY: Math.round(scrollY) };
        });

    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));

    const before = await grid();
    const slug = await page.evaluate(() => {
        const seen = [...document.querySelectorAll<HTMLElement>('a[data-slug]')].filter(
            (a) => a.getBoundingClientRect().top < innerHeight,
        );
        return seen.at(-1)?.dataset['slug'];
    });

    await page.locator(`a[data-slug="${slug}"]`).click();
    await expect(page.locator('html[data-show="photo"]')).toBeAttached();

    expect(await page.evaluate(() => innerWidth - document.documentElement.clientWidth)).toBe(0);

    await page.waitForTimeout(300); // a ResizeObserver frame

    expect((await grid()).height).toBe(before.height);

    await page.goBack();
    await expect(page.locator('html[data-show="grid"]')).toBeAttached();

    expect(await grid()).toEqual(before);
});

for (const [name, url, scrollbar] of [
    ['a grid that scrolls', 'http://localhost:4398/photos/many-04', true],
    ['a grid too short to scroll', 'http://localhost:4399/photos/harbour-dusk', false],
] as const) {
    test(`${name} does not shift after a dragged photo has uncovered it`, async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 1400 });
        await page.route('https://img.vancura.photos/**', (route) => route.abort());
        await page.goto(url);
        await expect(page.locator('main[data-view=photo][data-mode]')).toBeVisible();

        const tiles = page.locator('main[data-view=grid] a');
        const boxes = () =>
            tiles.evaluateAll((els: HTMLElement[]) =>
                els.map(({ style: s }) => [s.top, s.left, s.width, s.height].join(' ')),
            );

        await page.mouse.move(640, 200);
        await page.mouse.down();
        await page.mouse.move(640, 800, { steps: 5 });
        await expect(tiles.first()).toBeVisible();

        const behind = await boxes();

        await page.mouse.up();
        await expect(page.locator('html[data-show="grid"]')).toBeAttached();
        await page.waitForTimeout(300); // a ResizeObserver frame

        expect(await page.evaluate(() => innerWidth > document.documentElement.clientWidth)).toBe(scrollbar);
        expect(await boxes()).toEqual(behind);
    });
}

// Skipped while the blurb panel is hidden (`PANEL_CLASS.blurb`).
test.skip('dragging the scrollbar of a long blurb scrolls it and leaves the photo alone', async ({ page }) => {
    await page.route('https://img.vancura.photos/**', (route) => route.abort());
    await page.goto('http://localhost:4399/photos/harbour-dusk');
    await expect(page.locator('main[data-mode=fill]')).toBeAttached();

    const blurb = page.locator('[data-panel=blurb]');

    await blurb.evaluate((el) => {
        el.style.width = '500px'; // the scrollbar is in the centre zone, where a click zooms
        el.innerHTML = '<p>Line</p>'.repeat(40);
    });

    const b = await blurb.boundingBox();

    if (!b) {
        throw new Error('no blurb');
    }

    const x = b.x + b.width - 5;

    await page.mouse.move(x, b.y + 25);
    await page.mouse.down();
    await page.mouse.move(x, b.y + 100, { steps: 5 });

    expect(await blurb.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await expect(page.locator('html[data-peek]')).toHaveCount(0);

    await page.mouse.up();
    await page.mouse.click(x, b.y + 25);
    await page.mouse.move(640, 200, { steps: 5 }); // by now a press taken for one on the photo has zoomed it
    await expect(page.locator('main[data-mode=fill]')).toHaveAttribute('data-cursor', 'zoom-out');
    await expect(page.locator('html[data-peek]')).toHaveCount(0);
});
