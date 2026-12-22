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
