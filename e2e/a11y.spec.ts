import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

// Image origin is not reachable in tests: serve the fixture JPEG for the slug in the URL.
test.beforeEach(async ({ page }) => {
    await page.route('https://img.vancura.photos/**', async (route) => {
        const slug = /img\.vancura\.photos\/(.+)-(?:\d+|og)-[0-9a-f]{8}\.jpg$/.exec(route.request().url())?.[1];

        if (!slug) {
            return route.abort();
        }

        return route.fulfill({ contentType: 'image/jpeg', body: await readFile(`tests/fixtures/e2e/img/${slug}.jpg`) });
    });
});

async function seriousViolations(page: Page) {
    const { violations } = await new AxeBuilder({ page })
        .disableRules(['meta-viewport']) // pinch-zoom is off on purpose, see docs/spikes/browser.md "Decision"
        .analyze();

    return violations
        .filter((v) => v.impact === 'serious' || v.impact === 'critical')
        .map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

for (const path of ['/', '/photos', '/photos/harbour-dusk', '/contact']) {
    test(`no serious axe violations on ${path}`, async ({ page }) => {
        await page.goto(path);
        await page.waitForLoadState('networkidle');

        expect(await seriousViolations(page)).toEqual([]);
    });
}

test('no serious axe violations in the photo viewer with panels hidden', async ({ page }) => {
    await page.goto('/photos/harbour-dusk');
    await page.waitForLoadState('networkidle');
    await page.keyboard.press('i');
    await page.waitForTimeout(500); // panel fade

    expect(await seriousViolations(page)).toEqual([]);
});

test('no serious axe violations on the grid reached from the viewer', async ({ page }) => {
    await page.goto('/photos/harbour-dusk');
    await page.waitForLoadState('networkidle');
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/photos$/);
    await page.waitForTimeout(500); // view transition

    expect(await seriousViolations(page)).toEqual([]);
});
