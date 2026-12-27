import { expect, test } from '@playwright/test';

// A visitor whose text size is twice the normal one: what the text-scale tag gives a page on a phone.
test.use({
    launchOptions: {
        args: [
            '--blink-settings=defaultFontSize=32',
            '--host-resolver-rules=MAP fonts.vancura.dev ~NOTFOUND, MAP plausible.io ~NOTFOUND',
        ],
    },
});

test('all text follows a larger text size on a big screen', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/photos/harbour-dusk');
    await expect(page.locator('meta[name=text-scale]')).toHaveAttribute('content', 'scale');
    await expect(page.locator('[data-panel=title] time')).toHaveCSS('font-size', '26px');
    await expect(page.locator('[data-panel=site]')).toHaveCSS('font-size', '26px');
    await expect(page.locator('[data-panel=blurb]')).toHaveCSS('font-size', '32px');
});

for (const [width, height] of [
    [320, 568],
    [844, 390],
] as const) {
    test(`larger text grows only as far as the panels stay apart at ${width}x${height}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await page.goto('/photos/harbour-dusk');

        const at = await page.evaluate(() => {
            const rect = (selector: string) => {
                const el = document.querySelector(selector);

                if (!el) {
                    throw new Error(`${selector} is not rendered`);
                }

                return el.getBoundingClientRect();
            };

            const title = rect('[data-panel=title]');

            return {
                larger: Number.parseFloat(getComputedStyle(document.documentElement).fontSize) > 16,
                clear: rect('[data-panel=site] a').bottom <= title.top && title.bottom <= rect('[data-bottom]').top,
                sideBySide: rect('[data-panel=blurb]').right <= rect('[data-panel=camera]').left,
            };
        });

        expect(at).toEqual({ larger: true, clear: true, sideBySide: width > 640 });
    });
}
