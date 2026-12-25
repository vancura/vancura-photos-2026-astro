import { expect, type Page, test } from '@playwright/test';

// plausible.io is unreachable in tests (playwright.config.ts), so calls stay in the snippet's queue.
const events = (page: Page) => page.evaluate(() => (plausible.q ?? []).map((args) => args[0]));

test('stepping to the next photo sends a pageview; opening one from the grid does not', async ({ page }) => {
    await page.goto('/photos');
    await page.locator('a[data-slug=harbour-dusk]').click();
    await expect(page).toHaveURL(/\/photos\/harbour-dusk$/);
    await expect(page.locator('[aria-live=polite]')).toBeAttached();

    expect(await events(page)).toEqual([]); // pushState: Plausible's own script counts it

    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/\/photos\/ridge-pano$/);

    expect(await events(page)).toEqual(['pageview']);
});

test('the 404 page sends the 404 goal', async ({ page }) => {
    await page.goto('/photos/nope');

    expect(await events(page)).toEqual(['404']);
});

test('the email link sends the Email click goal', async ({ page }) => {
    await page.goto('/contact');
    await page.locator('a[data-mail]').click();

    expect(await events(page)).toEqual(['Email click']);
});
