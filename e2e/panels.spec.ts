import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('https://img.vancura.photos/**', async (route) => {
    const slug = /img\.vancura\.photos\/(.+)-(?:\d+|og)-[0-9a-f]{8}\.jpg$/.exec(route.request().url())?.[1];
    if (!slug) return route.abort();
    return route.fulfill({ contentType: 'image/jpeg', body: await readFile(`tests/fixtures/e2e/img/${slug}.jpg`) });
  });
});

async function open(page: Page, slug: string) {
  await page.goto(`/photos/${slug}`);
  await expect(page.locator('[aria-live=polite]')).toBeAttached();
}

test('I toggles panels and the choice persists across reload', async ({ page }) => {
  await open(page, 'harbour-dusk');
  await expect(page.locator('[data-panel=title]')).toBeVisible();
  await page.keyboard.press('i');
  await expect(page.locator('[data-panel=title]')).toBeHidden();
  await expect(page.locator('[data-panel=blurb]')).toBeHidden();
  await page.reload();
  await expect(page.locator('[aria-live=polite]')).toBeAttached();
  await expect(page.locator('[data-panel=title]')).toBeHidden();
  await page.keyboard.press('i');
  await expect(page.locator('[data-panel=title]')).toBeVisible();
  await expect(page.locator('[data-panel=camera]')).toBeVisible();
});

test('a tap on a panel hides the panels', async ({ page }) => {
  await open(page, 'harbour-dusk');
  await page.locator('[data-panel=blurb]').click();
  await expect(page.locator('[data-panel=title]')).toBeHidden();
  await expect(page).toHaveURL(/\/photos\/harbour-dusk$/);
});

test('photo without blurb or camera data shows only the title panel', async ({ page }) => {
  await open(page, 'ridge-pano');
  await expect(page.locator('[data-panel]')).toHaveCount(1);
  await expect(page.locator('[data-panel=title]')).toBeVisible();
});

test('grid button opens the grid without a page load', async ({ page }) => {
  await open(page, 'harbour-dusk');
  await page.evaluate(() => ((window as unknown as { kept: boolean }).kept = true));
  await page.getByRole('link', { name: 'All photos' }).click();
  await expect(page).toHaveURL(/\/photos$/);
  expect(await page.evaluate(() => (window as unknown as { kept?: boolean }).kept)).toBe(true);
});

test('the title is read once and has a hidden shadow layer', async ({ page }) => {
  await open(page, 'harbour-dusk');
  await expect(page.getByRole('heading', { name: 'Harbour at dusk', exact: true })).toHaveCount(1);
  await expect(page.locator('h1 [aria-hidden=true]')).toHaveText('Harbour at dusk');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('h1 [aria-hidden=true]')).toHaveText('Ridge panorama');
});

test('fit and fill are announced', async ({ page }) => {
  await open(page, 'harbour-dusk');
  await page.keyboard.press('f');
  await expect(page.locator('[aria-live=polite]')).toHaveText('Fit');
  await expect(page.locator('main[data-view=photo]')).toHaveAttribute('data-mode', 'fit');
  await page.waitForFunction(() => document.getAnimations().length === 0);
  await page.keyboard.press('f');
  await expect(page.locator('[aria-live=polite]')).toHaveText('Fill');
});

test('the blurb scrolls vertically by touch and is height-limited', async ({ page }) => {
  await open(page, 'harbour-dusk');
  const s = await page.locator('[data-panel=blurb]').evaluate((el) => {
    const c = getComputedStyle(el);
    return { ta: c.touchAction, ov: c.overflowY, mh: c.maxHeight };
  });
  expect(s).toMatchObject({ ta: 'pan-y', ov: 'auto' });
  expect(s.mh).not.toBe('none');
});

for (const [w, h] of [
  [390, 844],
  [320, 568],
] as const) {
  test(`panels do not overlap at ${w}x${h}`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await open(page, 'harbour-dusk');
    const boxes = await page.evaluate(() =>
      ['title', 'blurb', 'camera'].map((n) => {
        const r = document.querySelector(`[data-panel=${n}]`)?.getBoundingClientRect();
        return r ? { l: r.left, t: r.top, r: r.right, b: r.bottom } : null;
      }),
    );
    for (const b of boxes) {
      expect(b).not.toBeNull();
      if (b) {
        expect(b.l).toBeGreaterThanOrEqual(0);
        expect(b.r).toBeLessThanOrEqual(w);
        expect(b.b).toBeLessThanOrEqual(h);
      }
    }
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const c = boxes[j];
        if (!a || !c) continue;
        const apart = a.r <= c.l || c.r <= a.l || a.b <= c.t || c.b <= a.t;
        expect(apart, `panel ${i} vs ${j}`).toBe(true);
      }
  });
}
