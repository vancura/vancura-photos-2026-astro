import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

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

const W = 1280;
const H = 720;

async function open(page: Page, slug: string) {
    await page.goto(`/photos/${slug}`);
    await expect(page.locator('[aria-live=polite]')).toBeAttached();
}

const frame = (page: Page) => page.locator('.viewer-slot:not([inert]) .viewer-frame');
const box = (page: Page) =>
    frame(page).evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) };
    });
const settled = (page: Page) => page.waitForFunction(() => document.getAnimations().length === 0);
const mode = (page: Page) => page.locator('main[data-view=photo]').getAttribute('data-mode');
const cursorAt = (page: Page, x: number, y: number) =>
    page.evaluate(
        ([px, py]) => {
            const el = document.elementFromPoint(px ?? 0, py ?? 0);
            return el ? getComputedStyle(el).cursor : null;
        },
        [x, y],
    );

test('click centre toggles fit and back', async ({ page }) => {
    await open(page, 'harbour-dusk');

    expect(await mode(page)).toBe('fill');

    await page.mouse.click(W / 2, H / 2);

    expect(await mode(page)).toBe('fit');

    await settled(page);

    // 3000x2000 contained in 1280x720, centred.
    expect(await box(page)).toEqual({ x: 100, y: 0, width: 1080, height: 720 });

    await page.mouse.click(W / 2, H / 2);

    expect(await mode(page)).toBe('fill');

    await settled(page);

    // Cover, focus 0.3 0.5: 1280x853 at y = (720 - 853.33) * 0.5.
    expect(await box(page)).toEqual({ x: 0, y: -67, width: 1280, height: 853 });
});

test('click right edge goes to next photo', async ({ page }) => {
    await open(page, 'harbour-dusk');
    await page.mouse.click(W * 0.9, H / 2);
    await expect(page).toHaveURL(/\/photos\/ridge-pano$/);
    await expect(page.getByRole('heading', { name: 'Ridge panorama' })).toBeVisible();
    await page.mouse.click(W * 0.1, H / 2);
    await expect(page).toHaveURL(/\/photos\/harbour-dusk$/);
});

test('left edge of the first photo does nothing and shows no edge cursor', async ({ page }) => {
    await open(page, 'harbour-dusk');
    await page.mouse.move(W * 0.1, H / 2);

    expect(await cursorAt(page, W * 0.1, H / 2)).toBe('auto');

    await page.mouse.move(W * 0.9, H / 2);

    expect(await cursorAt(page, W * 0.9, H / 2)).toBe('e-resize');

    await page.mouse.move(W / 2, H / 2);

    expect(await cursorAt(page, W / 2, H / 2)).toBe('auto');

    await page.mouse.click(W * 0.1, H / 2);
    await expect(page.locator('.animating')).toHaveCount(0);
    await expect(page).toHaveURL(/\/photos\/harbour-dusk$/);
});

test('clicks on panels and links are not viewer taps', async ({ page }) => {
    await open(page, 'harbour-dusk');
    await page.getByRole('heading', { name: 'Harbour at dusk' }).click();

    expect(await mode(page)).toBe('fill');

    await expect(page).toHaveURL(/\/photos\/harbour-dusk$/);
});

test('mouse drag left goes to the next photo', async ({ page }) => {
    await open(page, 'harbour-dusk');
    await page.mouse.move(W * 0.7, H / 2);
    await page.mouse.down();
    await page.mouse.move(W * 0.4, H / 2, { steps: 5 });
    await page.mouse.up();
    await expect(page).toHaveURL(/\/photos\/ridge-pano$/);
});

test('fit persists across photo changes and resize', async ({ page }) => {
    await open(page, 'harbour-dusk');
    await page.keyboard.press('f');

    expect(await mode(page)).toBe('fit');

    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/\/photos\/ridge-pano$/);
    await settled(page);

    expect(await mode(page)).toBe('fit');

    await page.keyboard.press('ArrowLeft');
    await settled(page);
    await page.setViewportSize({ width: 600, height: 600 });

    // 3000x2000 contained in 600x600: 600x400 at y = 100.
    await expect.poll(() => box(page)).toEqual({ x: 0, y: 100, width: 600, height: 400 });
});

test('Space toggles fit but not when a link has focus', async ({ page }) => {
    await open(page, 'harbour-dusk');
    await page.keyboard.press(' ');

    expect(await mode(page)).toBe('fit');

    await settled(page);
    await page.getByRole('link', { name: 'Photos' }).focus();
    await page.keyboard.press('f');

    expect(await mode(page)).toBe('fit');
});

test('reduced motion toggles instantly', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, 'harbour-dusk');
    await page.mouse.click(W / 2, H / 2);

    expect(await mode(page)).toBe('fit');
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
    expect(await box(page)).toEqual({ x: 100, y: 0, width: 1080, height: 720 });

    await page.mouse.click(W * 0.9, H / 2);

    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);

    await expect(page).toHaveURL(/\/photos\/ridge-pano$/);
});

test.describe('touch', () => {
    test.use({ hasTouch: true });

    // Real touch input through Chrome, so touch-action decides whether the page or the browser gets the moves.
    async function swipe(page: Page, from: [number, number], to: [number, number]) {
        const cdp = await page.context().newCDPSession(page);
        const point = (t: number) => ({ x: from[0] + (to[0] - from[0]) * t, y: from[1] + (to[1] - from[1]) * t });

        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point(0)] });

        for (const t of [0.25, 0.5, 0.75, 1]) {
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point(t)] });
        }

        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }

    test('touch swipe down opens grid', async ({ page }) => {
        await open(page, 'harbour-dusk');
        await swipe(page, [W / 2, H * 0.3], [W / 2, H * 0.8]);
        await expect(page).toHaveURL(/\/photos$/);
    });

    test('touch swipe left goes to the next photo', async ({ page }) => {
        await open(page, 'harbour-dusk');
        await swipe(page, [W * 0.7, H / 2], [W * 0.3, H / 2]);
        await expect(page).toHaveURL(/\/photos\/ridge-pano$/);
    });

    test('touch swipe up asks for the panels', async ({ page }) => {
        await open(page, 'harbour-dusk');
        await page.evaluate(() => {
            document
                .querySelector('main')
                ?.addEventListener('viewer:show-panels', () => document.body.setAttribute('data-shown', ''));
        });
        await swipe(page, [W / 2, H * 0.8], [W / 2, H * 0.3]);
        await expect(page.locator('body[data-shown]')).toBeAttached();
        await expect(page).toHaveURL(/\/photos\/harbour-dusk$/);
    });
});

const slotX = (page: Page) =>
    page.locator('.viewer-slot:not([inert])').evaluate((el) => Math.round(el.getBoundingClientRect().x));
const trackTransform = (page: Page) =>
    page.locator('.viewer-track').evaluate((el) => (el as HTMLElement).style.transform);

test('a key press during a drag cancels the drag and the photo rests', async ({ page }) => {
    await open(page, 'harbour-dusk');
    await page.mouse.move(W * 0.7, H / 2);
    await page.mouse.down();
    await page.mouse.move(W * 0.6, H / 2, { steps: 3 });
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/\/photos\/ridge-pano$/);
    await settled(page);

    expect(await trackTransform(page)).toBe('');
    expect(await slotX(page)).toBe(0);

    // The rest of the gesture neither moves the track nor navigates again.
    await page.mouse.move(W * 0.2, H / 2, { steps: 3 });

    expect(await trackTransform(page)).toBe('');

    await page.mouse.up();
    await settled(page);
    await expect(page).toHaveURL(/\/photos\/ridge-pano$/);

    expect(await slotX(page)).toBe(0);
});

test('toggling fit during a drag cancels the drag and the release is not a tap', async ({ page }) => {
    await open(page, 'harbour-dusk');
    await page.mouse.move(W * 0.7, H / 2);
    await page.mouse.down();
    await page.mouse.move(W * 0.6, H / 2, { steps: 3 });
    await page.keyboard.press('f');

    expect(await trackTransform(page)).toBe('');
    expect(await mode(page)).toBe('fit');

    await page.mouse.up();
    await settled(page);

    expect(await mode(page)).toBe('fit');

    await expect(page).toHaveURL(/\/photos\/harbour-dusk$/);
});

test('dragging past the first photo resists', async ({ page }) => {
    await open(page, 'harbour-dusk');
    await page.mouse.move(W * 0.3, H / 2);
    await page.mouse.down();
    await page.mouse.move(W * 0.3 + 300, H / 2, { steps: 5 });

    const x = await slotX(page);

    expect(x).toBeGreaterThan(0);
    expect(x).toBeLessThan(150);

    await page.mouse.up();
    await settled(page);

    expect(await slotX(page)).toBe(0);
});
