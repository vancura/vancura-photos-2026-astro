import { expect, test } from '@playwright/test';

// A grid that scrolls: 24 photos, served by the second web server (see playwright.config.ts).
test.use({ baseURL: 'http://localhost:4398' });

test.beforeEach(({ page }) => page.route('https://img.vancura.photos/**', (route) => route.abort()));

for (const [name, how, reducedMotion] of [
    ['a drag down', 'drag', 'no-preference'],
    ['a drag down with reduced motion', 'drag', 'reduce'],
    ['Esc with reduced motion', 'Escape', 'reduce'],
] as const) {
    test(`${name} ends at the tile of the photo just seen, far from the one opened`, async ({ page }) => {
        await page.emulateMedia({ reducedMotion });
        await page.goto('/photos');

        const tiles = page.locator('main[data-view=grid] a');
        const slugs = await tiles.evaluateAll((els: HTMLElement[]) => els.map((a) => a.dataset['slug']));
        const viewer = page.locator('main[data-view=photo][data-mode]');

        await tiles.first().click();
        await expect(viewer).toBeVisible();
        await page.waitForFunction(() => document.getAnimations().length === 0);

        for (const slug of slugs.slice(1, 21)) {
            await page.keyboard.press('ArrowRight');
            await expect(page).toHaveURL(`/photos/${slug}`);
        }

        if (how === 'drag') {
            await page.mouse.move(640, 200);
            await page.mouse.down();
            await page.mouse.move(640, 600, { steps: 5 });
            await page.mouse.up();
        } else {
            await page.keyboard.press('Escape');
        }

        await expect(page).toHaveURL('/photos');
        await expect(tiles.nth(20)).toBeFocused();
        await page.waitForTimeout(300); // the browser may still put its own scroll position back
        await expect(tiles.nth(20)).toBeInViewport();
    });
}
