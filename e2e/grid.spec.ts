import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

// Image origin is not reachable in tests: serve the fixture JPEG for the slug in the URL.
test.beforeEach(async ({ page }) => {
  await page.route('https://img.vancura.photos/**', async (route) => {
    const slug = /img\.vancura\.photos\/(.+)-(?:\d+|og)-[0-9a-f]{8}\.jpg$/.exec(route.request().url())?.[1];
    if (!slug) return route.abort();
    return route.fulfill({ contentType: 'image/jpeg', body: await readFile(`tests/fixtures/e2e/img/${slug}.jpg`) });
  });
});

// At 1280 px the fixture lays out as three rows: harbour-dusk, ridge-pano, plain-room.
const tiles = (page: Page) => page.locator('[data-layout=justified] > a');
const focusedSlug = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset['slug']);
// A property on window survives only while the document does: proves a navigation stayed in place.
const mark = (page: Page) => page.evaluate(() => Object.assign(window, { sameDocument: true }));
const sameDocument = (page: Page) => page.evaluate(() => 'sameDocument' in window);

async function openGrid(page: Page) {
  await page.goto('/photos');
  await expect(tiles(page)).toHaveCount(3);
}

test('tiles have placeholders with the right ratio before images load', async ({ page }) => {
  await page.unrouteAll();
  await page.route('https://img.vancura.photos/**', (route) => route.abort());
  await openGrid(page);
  const sizes = await tiles(page).evaluateAll((as) =>
    as.map((a) => `${Math.round(a.getBoundingClientRect().width)}x${Math.round(a.getBoundingClientRect().height)}`),
  );
  // ridge-pano (10:1) and plain-room (2:3) keep their ratio. harbour-dusk (3:2) is alone above the panorama, a row
  // justified-layout cannot fit within tolerance: it clamps that row to 2 x 240 px and crops (its documented edge case).
  expect(sizes).toEqual(['1280x480', '1280x128', '85x128']);
  for (const tile of await tiles(page).all()) {
    await expect(tile).toHaveCSS('background-image', /^url\("data:image\/png/);
    expect(await tile.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(0);
  }
});

test('arrow keys move a visible focus and Enter opens the photo', async ({ page }) => {
  await openGrid(page);
  await page.keyboard.press('Tab'); // vancura.photos
  await page.keyboard.press('Tab'); // Contact
  await page.keyboard.press('Tab'); // the one tile in the tab order
  expect(await focusedSlug(page)).toBe('harbour-dusk');
  await page.keyboard.press('ArrowDown');
  expect(await focusedSlug(page)).toBe('ridge-pano');
  await expect(page.locator(':focus')).toHaveCSS('outline-style', 'solid');
  await expect(page.locator('[data-layout=justified] > a[tabindex="0"]')).toHaveCount(1);
  await page.keyboard.press('ArrowRight');
  expect(await focusedSlug(page)).toBe('plain-room');
  await page.keyboard.press('ArrowLeft');
  await mark(page);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/photos\/ridge-pano$/);
  await expect(page.getByRole('heading', { name: 'Ridge panorama' })).toBeVisible();
  await expect(page).toHaveTitle('Ridge panorama - vancura.photos');
  expect(await sameDocument(page)).toBe(true);
});

test('Esc from a photo opened in the grid returns with focus on its tile', async ({ page }) => {
  await openGrid(page);
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  const y = await page.evaluate(() => scrollY);
  expect(y).toBeGreaterThan(0);
  const length = await page.evaluate(() => history.length);
  await mark(page);
  await tiles(page).nth(2).click();
  await expect(page).toHaveURL(/\/photos\/plain-room$/);
  await expect(page.getByRole('heading', { name: 'Plain room' })).toBeVisible();
  await expect(page.locator('main[data-view=photo]')).toBeFocused(); // focus moves into the viewer
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/photos$/);
  await expect.poll(() => focusedSlug(page)).toBe('plain-room');
  expect(await page.evaluate(() => history.length)).toBe(length + 1); // one push, then back (not a second push)
  expect(await page.evaluate(() => scrollY)).toBe(y);
  await expect(page).toHaveTitle('Photos - vancura.photos');
  expect(await sameDocument(page)).toBe(true);
});

test('Esc on a photo entered directly mounts the grid in place, and Back returns to the photo', async ({ page }) => {
  await page.goto('/photos/ridge-pano');
  await expect(page.locator('[aria-live=polite]')).toBeAttached();
  await mark(page);
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/photos$/);
  await expect(tiles(page)).toHaveCount(3);
  await expect.poll(() => focusedSlug(page)).toBe('ridge-pano');
  await expect(page.getByRole('link', { name: 'Contact' })).toBeVisible();
  await expect(page.locator('main[data-view=photo]')).toBeHidden();
  await page.goBack();
  await expect(page).toHaveURL(/\/photos\/ridge-pano$/);
  await expect(page.getByRole('heading', { name: 'Ridge panorama' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'A long mountain ridge under a flat sky' })).toBeVisible();
  expect(await sameDocument(page)).toBe(true);
});

test('opening and closing a photo animate the shared photo, except under reduced motion', async ({ page }) => {
  // Counts transitions whose ::view-transition-group(photo) ran, i.e. one element per side carried the name.
  await page.addInitScript(() => {
    const counts = { started: 0, shared: 0 };
    Object.assign(window, { counts });
    const start = document.startViewTransition.bind(document);
    document.startViewTransition = (update?: ViewTransitionUpdateCallback) => {
      counts.started++;
      const t = start(update);
      t.ready.then(
        () => {
          const names = document.getAnimations().map((a) => (a.effect as KeyframeEffect | null)?.pseudoElement);
          if (names.includes('::view-transition-group(photo)')) counts.shared++;
        },
        () => {},
      );
      return t;
    };
  });
  const counts = () => page.evaluate(() => (window as unknown as { counts: { started: number; shared: number } }).counts);
  await openGrid(page);
  await tiles(page).first().click();
  await expect(page.getByRole('heading', { name: 'Harbour at dusk' })).toBeVisible();
  await expect.poll(counts).toEqual({ started: 1, shared: 1 });
  await page.keyboard.press('Escape');
  await expect.poll(() => focusedSlug(page)).toBe('harbour-dusk');
  await expect.poll(counts).toEqual({ started: 2, shared: 2 });
  await page.waitForFunction(() => document.getAnimations().length === 0);
  // The name is only lent to the tile for the transition.
  expect(await tiles(page).locator('img').evaluateAll((imgs) => imgs.map((i) => getComputedStyle(i).viewTransitionName))).toEqual([
    'none',
    'none',
    'none',
  ]);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await tiles(page).first().click();
  await expect(page.getByRole('heading', { name: 'Harbour at dusk' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect.poll(() => focusedSlug(page)).toBe('harbour-dusk');
  expect((await counts()).started).toBe(2);
});

test('inactive tiles are dimmed by an overlay, not a filter, until hovered', async ({ page }) => {
  await openGrid(page);
  const overlay = () => tiles(page).first().evaluate((a) => getComputedStyle(a, '::after').opacity);
  expect(Number(await overlay())).toBeGreaterThan(0);
  await tiles(page).first().hover();
  await expect.poll(overlay).toBe('0');
  await expect(tiles(page).locator('img').first()).toHaveCSS('filter', 'none');
});

test('pinch-zoom is off on every page, and the page still pans', async ({ page }) => {
  for (const path of ['/', '/photos', '/contact']) {
    await page.goto(path);
    await expect(page.locator('meta[name=viewport]')).toHaveAttribute('content', /maximum-scale=1, user-scalable=no/);
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).touchAction)).toBe('pan-x pan-y');
  }
});

test.describe('touch', () => {
  test.use({ hasTouch: true, isMobile: true });

  test('touch devices are not dimmed', async ({ page }) => {
    await openGrid(page);
    expect(await page.evaluate(() => matchMedia('(hover: none)').matches)).toBe(true);
    const tile = tiles(page).first();
    expect(await tile.evaluate((a) => getComputedStyle(a, '::after').content)).toBe('none'); // no overlay
    await expect(tile.locator('img')).toHaveCSS('filter', 'none');
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the static grid links every photo, and every image has a src and a srcset', async ({ page }) => {
    await page.goto('/photos');
    const imgs = page.locator('main.grid img');
    await expect(imgs).toHaveCount(3);
    for (const img of await imgs.all()) {
      await expect(img).toHaveAttribute('src', /^https:\/\/img\.vancura\.photos\//);
      await expect(img).toHaveAttribute('srcset', /480w/);
    }
  });
});
