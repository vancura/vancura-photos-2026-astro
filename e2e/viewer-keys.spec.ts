import { readFile } from 'node:fs/promises';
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

// The viewer mounts after load and /photos.json; its live region marks it as ready.
async function open(page: Page, slug: string) {
    await page.goto(`/photos/${slug}`);
    await expect(page.locator('[aria-live=polite]')).toBeAttached();
}

test('ArrowRight moves to the next photo and replaces history', async ({ page }) => {
    await open(page, 'harbour-dusk');

    const length = await page.evaluate(() => history.length);

    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/\/photos\/ridge-pano$/);
    await expect(page.getByRole('heading', { name: 'Ridge panorama' })).toBeVisible();
    await expect(page.getByRole('img', { name: 'A long mountain ridge under a flat sky' })).toBeVisible();
    await expect(page.locator('[data-panel=blurb], [data-panel=camera]')).toHaveCount(0);
    await expect(page).toHaveTitle('Ridge panorama – Václav Vančura Photography');

    expect(await page.evaluate(() => history.length)).toBe(length);
});

test('held ArrowRight jumps without animating', async ({ page }) => {
    await open(page, 'harbour-dusk');
    await page.keyboard.down('ArrowRight');

    expect(await page.locator('.animating').count()).toBe(1); // a single press slides

    await page.keyboard.down('ArrowRight'); // repeat: true

    expect(await page.locator('.animating').count()).toBe(0);

    await page.keyboard.up('ArrowRight');
    await expect(page).toHaveURL(/\/photos\/plain-room$/);

    // Only the current photo and its neighbour keep a src: harbour-dusk was dropped.
    await expect(page.locator('main[data-view=photo] img[src*="harbour-dusk"]')).toHaveCount(0);
});

test('ArrowLeft on the first photo does nothing', async ({ page }) => {
    await open(page, 'harbour-dusk');
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('.animating')).toHaveCount(0);
    await expect(page).toHaveURL(/\/photos\/harbour-dusk$/);
    await expect(page.getByRole('heading', { name: 'Harbour at dusk' })).toBeVisible();
});

test('Esc opens the grid', async ({ page }) => {
    await open(page, 'ridge-pano');
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/photos$/);
});

test('photo change is announced', async ({ page }) => {
    await open(page, 'harbour-dusk');
    await expect(page.locator('[aria-live=polite]')).toHaveText('');
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('[aria-live=polite]')).toHaveText('Ridge panorama');
});

test('popstate to another photo jumps to it', async ({ page }) => {
    await open(page, 'harbour-dusk');

    // An entry for another photo in this document, as a reload-then-Back can leave behind.
    await page.evaluate(() =>
        history.pushState(
            { view: { kind: 'photo', slug: 'plain-room' }, openedFromGrid: false },
            '',
            '/photos/plain-room',
        ),
    );

    await page.goBack();
    await page.goForward();
    await expect(page).toHaveURL(/\/photos\/plain-room$/);
    await expect(page.getByRole('heading', { name: 'Plain room' })).toBeVisible();
    await expect(page.locator('[aria-live=polite]')).toHaveText('Plain room');
});

test('reduced motion never animates', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, 'harbour-dusk');
    await page.keyboard.down('ArrowRight');

    expect(await page.locator('.animating').count()).toBe(0);

    await page.keyboard.up('ArrowRight');
    await expect(page).toHaveURL(/\/photos\/ridge-pano$/);
});

test('the viewer takes over without moving the photo', async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 800 });

    let release = (): void => {};

    const held = new Promise<void>((r) => (release = r));

    await page.route('**/photos.json', async (route) => {
        await held;
        await route.continue();
    });

    await page.goto('/photos/harbour-dusk');

    const img = page.getByRole('img', { name: 'Boats moored in a harbour at dusk' });
    const pos = () =>
        img.evaluate((el) => {
            const r = el.getBoundingClientRect();
            return { x: r.x, y: r.y, width: r.width, height: r.height };
        });

    const before = await pos(); // static page: object-fit cover, focus 0.3 0.5

    release();

    await expect(page.locator('[aria-live=polite]')).toBeAttached();
    const after = await pos();

    // The client frame is the cover rect itself: 3000x2000 in 800x800 -> 1200x800 at x = (800 - 1200) * 0.3.
    expect(before).toMatchObject({ x: 0, y: 0, width: 800, height: 800 });
    expect(after).toMatchObject({ x: -120, y: 0, width: 1200, height: 800 });
});

test('only the current slot is exposed to assistive tech', async ({ page }) => {
    await open(page, 'harbour-dusk');
    await page.keyboard.press('ArrowRight'); // ridge-pano, with both neighbours loaded
    await expect(page.locator('.viewer-slot img[src]')).toHaveCount(3);
    await expect(page.locator('.viewer-slot:not([inert])')).toHaveCount(1);
    await expect(page.locator('.viewer-slot:not([inert]) img:not(.pending)')).toHaveCount(1);

    // Chrome's own accessibility tree (Playwright's role engine does not model inert).
    const cdp = await page.context().newCDPSession(page);

    const { nodes } = await cdp.send('Accessibility.getFullAXTree');
    const images = nodes.filter((n) => !n.ignored && n.role?.value === 'image').map((n) => n.name?.value);

    expect(images).toEqual(['A long mountain ridge under a flat sky']);
});

test('a photo loaded in fit mode still gets the file for fill', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' }); // or the glimpse's grid may ask for a thumbnail first
    await open(page, 'harbour-dusk');
    await page.keyboard.press('f');
    await expect(page.locator('main[data-view=photo]')).toHaveAttribute('data-mode', 'fit');

    const file = page.waitForRequest(/\/plain-room-/);

    await page.keyboard.press('ArrowRight'); // plain-room (2000x3000) is now loaded while in fit mode

    // fit would need ~480 px (720 px high), fill needs the 1280 px viewport width: the 1600 file
    expect((await file).url()).toMatch(/plain-room-1600-/);
});

test('the canonical URL follows client-side navigation', async ({ page }) => {
    const canonical = page.locator('link[rel=canonical]');

    await open(page, 'harbour-dusk');
    await expect(canonical).toHaveAttribute('href', 'https://vancura.photos/photos/harbour-dusk');
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/\/photos\/ridge-pano$/);
    await expect(canonical).toHaveAttribute('href', 'https://vancura.photos/photos/ridge-pano');
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/photos$/);
    await expect(canonical).toHaveAttribute('href', 'https://vancura.photos/photos');
    await page.goBack();
    await expect(canonical).toHaveAttribute('href', 'https://vancura.photos/photos/ridge-pano');
});

test('the home page keeps "/" as canonical until the viewer navigates', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('[aria-live=polite]')).toBeAttached();
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', 'https://vancura.photos/');
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute(
        'href',
        'https://vancura.photos/photos/ridge-pano',
    );
});

test('the meta description follows client-side navigation like the static page', async ({ page }) => {
    const description = page.locator('meta[name=description]');
    const staticText = async (path: string) =>
        /<meta name="description" content="([^"]*)"/.exec(await (await page.request.get(path)).text())?.[1] ?? '';
    const ridge = await staticText('/photos/ridge-pano');
    const grid = await staticText('/photos');
    const harbour = await staticText('/photos/harbour-dusk');

    expect(new Set([ridge, grid, harbour]).size).toBe(3);

    await open(page, 'harbour-dusk');
    await expect(description).toHaveAttribute('content', harbour);
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/\/photos\/ridge-pano$/);
    await expect(description).toHaveAttribute('content', ridge);
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/photos$/);
    await expect(description).toHaveAttribute('content', grid);
    await page.goBack();
    await expect(description).toHaveAttribute('content', ridge);
});

test('the home page description comes back when the URL returns to it', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('[aria-live=polite]')).toBeAttached();

    const description = page.locator('meta[name=description]');
    const home = await description.getAttribute('content');

    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/photos$/);
    await expect(description).not.toHaveAttribute('content', home ?? '');
    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
    await expect(description).toHaveAttribute('content', home ?? '');
});

test('an entry image that fails to load shows a message and arrows still navigate', async ({ page }) => {
    const errors: string[] = [];

    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

    await page.route('https://img.vancura.photos/harbour-dusk-*', (route) => route.fulfill({ status: 404 }));
    await open(page, 'harbour-dusk');
    await expect(page.locator('.viewer-error')).toBeVisible();
    await expect(page.locator('.viewer-error')).toHaveText('This photo could not be loaded.');
    await expect(page.locator('[aria-live=polite]')).toHaveText('This photo could not be loaded.');

    expect(errors.some((e) => e.includes('viewer: could not load') || e.includes('entry image did not load'))).toBe(
        true,
    );

    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/\/photos\/ridge-pano$/);
    await expect(page.getByRole('img', { name: 'A long mountain ridge under a flat sky' })).toBeVisible();
    await expect(page.locator('.viewer-slot:not([inert]) .viewer-error')).toHaveCount(0);
});

test('a neighbour that fails to load shows the message when reached, and the next photo still loads', async ({
    page,
}) => {
    await page.route('https://img.vancura.photos/ridge-pano-*', (route) => route.fulfill({ status: 404 }));
    await open(page, 'harbour-dusk');
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/\/photos\/ridge-pano$/);
    await expect(page.locator('.viewer-error')).toBeVisible();
    await expect(page.locator('[aria-live=polite]')).toHaveText('Ridge panorama. This photo could not be loaded.');
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/\/photos\/plain-room$/);
    await expect(page.getByRole('img', { name: 'An empty room with grey walls' })).toBeVisible();
});

test('a photo that fails after it is reached still announces its title with the message', async ({ page }) => {
    let release = (): void => {};

    const held = new Promise<void>((r) => {
        release = r;
    });

    await page.route('https://img.vancura.photos/ridge-pano-*', async (route) => {
        await held; // the 404 lands only once the viewer is already on this photo
        await route.fulfill({ status: 404 });
    });

    await open(page, 'harbour-dusk');
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('[aria-live=polite]')).toHaveText('Ridge panorama');

    release();

    await expect(page.locator('.viewer-error')).toBeVisible();
    await expect(page.locator('[aria-live=polite]')).toHaveText('Ridge panorama. This photo could not be loaded.');
});

test('an entry image that failed is requested again when the photo is reached again', async ({ page }) => {
    let down = true;

    await page.route('https://img.vancura.photos/harbour-dusk-*', (route) => (down ? route.abort() : route.fallback()));
    await open(page, 'harbour-dusk');
    await expect(page.locator('.viewer-error')).toBeVisible();

    down = false;

    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/\/photos\/ridge-pano$/);
    await page.keyboard.press('ArrowLeft'); // harbour-dusk never left the three slots
    await expect(page).toHaveURL(/\/photos\/harbour-dusk$/);
    await expect(page.locator('.viewer-slot:not([inert]) img:not(.pending)')).toBeVisible();
    await expect(page.locator('.viewer-error')).toHaveCount(0);
    await expect(page.locator('[aria-live=polite]')).toHaveText('Harbour at dusk');
});

test('a neighbour that failed while preloading is requested again when first reached', async ({ page }) => {
    let down = true;

    await page.route('https://img.vancura.photos/ridge-pano-*', (route) => (down ? route.abort() : route.fallback()));
    await open(page, 'harbour-dusk');
    await expect(page.locator('.viewer-slot[inert] .viewer-error')).toHaveCount(1);

    down = false;

    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.viewer-slot:not([inert]) img:not(.pending)')).toBeVisible();
    await expect(page.locator('.viewer-error')).toHaveCount(0);
    await expect(page.locator('[aria-live=polite]')).toHaveText('Ridge panorama');
});

test('a /photos.json without the page slug stays on the static page instead of reloading', async ({ page }) => {
    const navigations: string[] = [];

    page.on('load', (p) => navigations.push(p.url())); // one per document load

    const logged = page.waitForEvent('console', (m) => m.text().includes('staying on the static page'));

    await page.route('**/photos.json', (route) => route.fulfill({ json: [] }));
    await page.goto('/photos/harbour-dusk');
    await logged;
    await expect(page.getByRole('heading', { name: 'Harbour at dusk' })).toBeVisible();

    expect(navigations).toHaveLength(1);
});
