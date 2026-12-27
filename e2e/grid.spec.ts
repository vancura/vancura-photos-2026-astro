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

// At 1280 px the fixture lays out as three rows: harbour-dusk, ridge-pano, plain-room.
const tiles = (page: Page) => page.locator('[data-layout=justified] > a');
const focusedSlug = (page: Page) =>
    page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset['slug']);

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

    const photos: { width: number; height: number }[] = await (await page.request.get('/photos.json')).json();

    // Every tile keeps its photo's ratio, also harbour-dusk alone above the panorama (720x480, the row stays ragged).
    for (const [i, p] of photos.entries()) {
        const box = await tiles(page).nth(i).boundingBox();

        expect((box?.width ?? 0) / (box?.height ?? 1)).toBeCloseTo(p.width / p.height, 1);
    }

    for (const tile of await tiles(page).all()) {
        await expect(tile).toHaveCSS('background-image', /^url\("data:image\/png/);

        expect(await tile.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(0);
    }
});

test('arrow keys move a visible focus and Enter opens the photo', async ({ page }) => {
    await openGrid(page);
    await page.keyboard.press('Tab'); // the site name
    await page.keyboard.press('Tab'); // vancura.dev
    await page.keyboard.press('Tab'); // the one tile in the tab order

    expect(await focusedSlug(page)).toBe('harbour-dusk');

    await page.keyboard.press('ArrowRight');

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
    await expect(page).toHaveTitle('Ridge panorama – Václav Vančura Photography');

    expect(await sameDocument(page)).toBe(true);
});

for (const key of ['Enter', 'Space']) {
    test(`${key} opens the focused photo, and ArrowUp goes back to its tile`, async ({ page }) => {
        await openGrid(page);

        const length = await page.evaluate(() => history.length);

        await mark(page);
        await page.keyboard.press('ArrowRight');
        await page.keyboard.press('ArrowRight');
        await page.keyboard.press(key);
        await expect(page).toHaveURL(/\/photos\/ridge-pano$/);
        await expect(page.locator('main[data-view=photo][data-mode]')).toBeVisible();
        await expect(page.getByRole('heading', { name: 'Ridge panorama' })).toBeVisible();
        await page.keyboard.press('ArrowUp');
        await expect(page).toHaveURL(/\/photos$/);
        await expect.poll(() => focusedSlug(page)).toBe('ridge-pano');

        expect(await page.evaluate(() => history.length)).toBe(length + 1);
        expect(await sameDocument(page)).toBe(true);
    });
}

test('ArrowDown and ArrowUp move the focus between rows and stay on the grid', async ({ page }) => {
    await openGrid(page);
    await page.keyboard.press('ArrowRight');

    // One tile per row here; the last Down and the last Up are at the edge.
    for (const [key, slug] of [
        ['ArrowDown', 'ridge-pano'],
        ['ArrowDown', 'plain-room'],
        ['ArrowDown', 'plain-room'],
        ['ArrowUp', 'ridge-pano'],
        ['ArrowUp', 'harbour-dusk'],
        ['ArrowUp', 'harbour-dusk'],
    ] as const) {
        await page.keyboard.press(key);

        expect(await focusedSlug(page)).toBe(slug);
    }

    await expect(page).toHaveURL(/\/photos$/);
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

    await expect(page).toHaveTitle('Photos – Václav Vančura Photography');

    expect(await sameDocument(page)).toBe(true);
});

const WHITE = 'rgb(255, 255, 255)';

/** The colour of the focused element's outline, or `none`. */
const outline = (page: Page) =>
    page.evaluate(() => {
        const { outlineStyle, outlineColor } = getComputedStyle(document.activeElement ?? document.body);

        return outlineStyle === 'none' ? 'none' : outlineColor;
    });

/** Waits for a closing photo to land on its tile: the outline is not shown before. */
const landed = (page: Page) => expect(page.locator('html')).not.toHaveAttribute('data-closing');

for (const from of ['the grid', 'its own page']) {
    test(`closing a photo opened from ${from} shows no focus outline until a navigation key`, async ({ page }) => {
        if (from === 'the grid') {
            await openGrid(page);
            await tiles(page).first().click();
        } else {
            await page.goto('/photos/harbour-dusk');
        }

        await expect(page.locator('main[data-view=photo][data-mode]')).toBeVisible();
        await page.keyboard.press('i'); // any other key does not count as navigation
        await page.keyboard.press('Escape');
        await expect.poll(() => focusedSlug(page)).toBe('harbour-dusk');
        await landed(page);

        expect(await outline(page)).toBe('none');

        await page.keyboard.press('ArrowRight');

        expect(await focusedSlug(page)).toBe('ridge-pano');
        expect(await outline(page)).toBe(WHITE);

        // A keyboard visitor keeps the outline through a photo and back; the mouse takes it away.
        await page.keyboard.press('Enter');
        await expect(page).toHaveURL(/\/photos\/ridge-pano$/);
        await expect(page.locator('main[data-view=photo][data-mode]')).toBeVisible(); // now the viewer takes keys
        await page.keyboard.press('Escape');
        await expect.poll(() => focusedSlug(page)).toBe('ridge-pano');
        await expect.poll(() => outline(page)).toBe(WHITE);

        await page.mouse.move(640, 200);
        await page.mouse.down();
        await tiles(page).first().focus();

        expect(await outline(page)).toBe('none');
    });
}

test('the outline fades in once a closing photo has landed on its tile', async ({ page }) => {
    // Holds the animation still, so the check in the middle of it does not depend on timing.
    await page.addInitScript(() => {
        const start = document.startViewTransition.bind(document);

        document.startViewTransition = (update?: ViewTransitionUpdateCallback) => {
            const t = start(update);

            void t.ready.then(() => {
                if (document.documentElement.dataset['show'] === 'grid') {
                    for (const a of document.getAnimations()) {
                        a.pause();
                    }

                    Object.assign(window, { held: true });
                }
            });

            return t;
        };
    });

    await openGrid(page);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await expect(page.locator('main[data-view=photo][data-mode]')).toBeVisible();
    await expect(page.locator('html')).not.toHaveAttribute('data-opening');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => 'held' in window);

    expect(await focusedSlug(page)).toBe('harbour-dusk');
    expect(await outline(page)).toBe('rgba(0, 0, 0, 0)');

    const faded = await page.evaluate(
        () =>
            new Promise<string>((resolve) => {
                document.addEventListener('transitionend', (e) => resolve(e.propertyName), { once: true });

                for (const a of document.getAnimations()) {
                    a.finish();
                }
            }),
    );

    expect(faded).toBe('outline-color');
    expect(await outline(page)).toBe(WHITE);
});

test('Option+Tab, which moves between links in Safari, shows the outline; Alt+Left does not', async ({ page }) => {
    await openGrid(page);

    for (const [key, style] of [
        ['Alt+ArrowLeft', 'none'],
        ['Alt+Tab', WHITE],
    ] as const) {
        await page.keyboard.press(key);
        await tiles(page).first().focus();

        expect(await outline(page)).toBe(style);
    }
});

test('Left and Right start on the grid with nothing focused; other keys and shortcuts do not', async ({ page }) => {
    await openGrid(page);

    for (const key of ['ArrowDown', 'Shift', 'Control+ArrowRight']) {
        await page.keyboard.press(key);

        expect(await focusedSlug(page)).toBeUndefined();
    }

    await page.keyboard.press('ArrowRight');

    expect(await focusedSlug(page)).toBe('harbour-dusk');
    expect(await outline(page)).toBe(WHITE);
});

test('with nothing focused, Left and Right start at a tile on screen, without a jump', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 320 });
    await openGrid(page);

    const blur = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));

    const y = await page.evaluate(() => scrollY);

    expect(y).toBeGreaterThan(400); // only a sliver of the first tile still shows

    await page.keyboard.press('ArrowRight');

    expect(await focusedSlug(page)).toBe('ridge-pano');
    expect(await page.evaluate(() => scrollY)).toBe(y);

    // The last one used, while it is on screen; the first one on screen after scrolling away from it.
    await page.keyboard.press('ArrowRight');

    expect(await focusedSlug(page)).toBe('plain-room');

    await blur();
    await page.keyboard.press('ArrowLeft');

    expect(await focusedSlug(page)).toBe('plain-room');

    await blur();
    await page.evaluate(() => scrollTo(0, 0));
    await page.keyboard.press('ArrowRight');

    expect(await focusedSlug(page)).toBe('harbour-dusk');
});

test('an arrow key in a photo does not move the focus in the grid behind it', async ({ page }) => {
    await openGrid(page);
    await tiles(page).first().click();
    await expect(page.locator('main[data-view=photo][data-mode]')).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/\/photos\/ridge-pano$/);
    await expect(page.locator('main[data-view=photo]')).toBeFocused();
});

test('Esc on a photo entered directly mounts the grid in place, and Back returns to the photo', async ({ page }) => {
    await page.goto('/photos/ridge-pano');
    await expect(page.locator('[aria-live=polite]')).toBeAttached();
    await mark(page);
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/photos$/);
    await expect(tiles(page)).toHaveCount(3);
    await expect.poll(() => focusedSlug(page)).toBe('ridge-pano');
    await expect(page.getByRole('link', { name: 'vancura.dev' })).toBeVisible();
    await expect(page.locator('main[data-view=photo]')).toBeHidden();
    await page.goBack();
    await expect(page).toHaveURL(/\/photos\/ridge-pano$/);
    await expect(page.getByRole('heading', { name: 'Ridge panorama' })).toBeVisible();
    await expect(page.getByRole('img', { name: 'A long mountain ridge under a flat sky' })).toBeVisible();

    expect(await sameDocument(page)).toBe(true);
});

test('the header the client builds is the same as the one on the grid page', async ({ page }) => {
    const header = () =>
        page.locator('.grid-header').evaluate((el) => [el.className, ...[...el.children].map((a) => a.outerHTML)]);

    await page.goto('/photos');

    const onGridPage = await header();

    await page.goto('/photos/ridge-pano');
    await expect(page.locator('[aria-live=polite]')).toBeAttached();
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/photos$/);

    expect(await header()).toEqual(onGridPage);
});

test('the header has short labels below 640 px', async ({ page }) => {
    const labels = () => page.locator('.grid-header a').allInnerTexts();

    await page.setViewportSize({ width: 639, height: 800 });
    await page.goto('/photos');

    expect(await labels()).toEqual(['VANČURA PHOTOS', '\u2192 DEV']);

    await page.setViewportSize({ width: 640, height: 800 });

    expect(await labels()).toEqual(['VÁCLAV VANČURA PHOTOGRAPHY', '\u2192 VANCURA.DEV']);
});

test('the header links can be hit around their words, almost the whole height of the header', async ({ page }) => {
    await page.goto('/photos');

    const [header, ...links] = await page
        .locator('.grid-header, .grid-header a')
        .evaluateAll((els) => els.map((el) => [el.getBoundingClientRect().top, el.getBoundingClientRect().bottom]));

    expect(header).toEqual([0, 48]);
    expect(links).toEqual([
        [4, 44],
        [4, 44],
    ]);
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
                    const names = document
                        .getAnimations()
                        .map((a) => (a.effect as KeyframeEffect | null)?.pseudoElement);

                    if (names.includes('::view-transition-group(photo)')) {
                        counts.shared++;
                    }
                },
                () => {},
            );
            return t;
        };
    });

    const counts = () =>
        page.evaluate(() => (window as unknown as { counts: { started: number; shared: number } }).counts);

    await openGrid(page);
    await tiles(page).first().click();
    await expect(page.getByRole('heading', { name: 'Harbour at dusk' })).toBeVisible();
    await expect.poll(counts).toEqual({ started: 1, shared: 1 });
    await page.keyboard.press('Escape');
    await expect.poll(() => focusedSlug(page)).toBe('harbour-dusk');
    await expect.poll(counts).toEqual({ started: 2, shared: 2 });
    await page.waitForFunction(() => document.getAnimations().length === 0);

    // The name is only lent to the tile for the transition.
    expect(
        await tiles(page)
            .locator('img')
            .evaluateAll((imgs) => imgs.map((i) => getComputedStyle(i).viewTransitionName)),
    ).toEqual(['none', 'none', 'none']);

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await tiles(page).first().click();
    await expect(page.getByRole('heading', { name: 'Harbour at dusk' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect.poll(() => focusedSlug(page)).toBe('harbour-dusk');

    expect((await counts()).started).toBe(2);
});

for (const [width, height] of [
    [1280, 800],
    [390, 844],
]) {
    test(`the client grid takes over the static one in place at ${width}x${height}`, async ({ page }) => {
        await page.setViewportSize({ width: width ?? 0, height: height ?? 0 });

        // Hold the app script back, as on a slow network, so the static page gets its first paint before the client runs.
        await page.route('**/_astro/*.js', async (route) => {
            await new Promise((r) => setTimeout(r, 300));
            await route.continue();
        });

        const requested: string[] = [];

        page.on('request', (r) => {
            if (r.url().startsWith('https://img.vancura.photos/')) {
                requested.push(r.url());
            }
        });

        await page.addInitScript(() => {
            const shift = { sum: 0, firstImg: null as Element | null };

            Object.assign(window, { shift });

            new PerformanceObserver((list) => {
                for (const e of list.getEntries()) {
                    shift.sum += (e as PerformanceEntry & { value: number }).value;
                }
            }).observe({ type: 'layout-shift', buffered: true });

            // 'interactive' comes after parsing and before module scripts run: the static grid, not yet adopted.
            document.addEventListener('readystatechange', () => {
                if (document.readyState === 'interactive') {
                    shift.firstImg = document.querySelector('main img');
                }
            });
        });

        await page.goto('/photos');
        await expect(tiles(page)).toHaveCount(3);
        await page.waitForFunction(() => [...document.images].every((i) => i.complete));
        await page.waitForTimeout(100);

        const result = await page.evaluate(() => {
            const { shift } = window as unknown as { shift: { sum: number; firstImg: Element | null } };

            return {
                sum: shift.sum,
                same:
                    shift.firstImg !== null &&
                    shift.firstImg === document.querySelector('[data-layout=justified] > a img'),
            };
        });

        expect(result.same).toBe(true);
        expect(result.sum).toBeLessThan(0.1);
        expect(requested.length).toBeGreaterThan(0);
        expect(new Set(requested).size).toBe(requested.length); // no image requested twice
    });
}

test('only one main landmark is exposed, in either view', async ({ page }) => {
    const exposed = page.locator('main:not([hidden]):not([aria-hidden="true"])');

    await openGrid(page);
    await expect(exposed).toHaveCount(1);
    await tiles(page).first().click();
    await expect(page.getByRole('heading', { name: 'Harbour at dusk' })).toBeVisible();
    await expect(exposed).toHaveCount(1);
    await expect(exposed).toHaveAttribute('data-view', 'photo');
    await page.keyboard.press('Escape');
    await expect.poll(() => focusedSlug(page)).toBe('harbour-dusk');
    await expect(exposed).toHaveCount(1);
    await expect(exposed).toHaveAttribute('data-view', 'grid');
});

test('tiles show at full brightness and HDR, hovered or not', async ({ page }) => {
    await openGrid(page);

    const tile = tiles(page).first();

    const look = () =>
        tile.evaluate((a) => {
            const img = getComputedStyle(a.querySelector('img') ?? a);

            return {
                overlay: getComputedStyle(a, '::after').content,
                limit: img.getPropertyValue('dynamic-range-limit'),
                filter: img.filter,
                opacity: img.opacity,
            };
        });

    const full = { overlay: 'none', limit: 'no-limit', filter: 'none', opacity: '1' };

    expect(await look()).toEqual(full);

    await tile.hover();
    expect(await look()).toEqual(full);
});

test('pinch-zoom is off on every page, and the page still pans', async ({ page }) => {
    for (const path of ['/', '/photos']) {
        await page.goto(path);

        await expect(page.locator('meta[name=viewport]')).toHaveAttribute(
            'content',
            /maximum-scale=1, user-scalable=no/,
        );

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

test('/photos.json is prefetched on idle after the grid mounts', async ({ page }) => {
    const request = page.waitForRequest((r) => r.url().endsWith('/photos.json'));

    await openGrid(page);
    await request; // nothing was clicked
});

test('opening a tile while /photos.json fails loads the static photo page', async ({ page }) => {
    await page.route('**/photos.json', (route) => route.fulfill({ status: 500 }));
    await openGrid(page);
    await mark(page);
    await tiles(page).first().click();
    await expect(page).toHaveURL(/\/photos\/harbour-dusk$/);
    await expect(page.getByRole('heading', { name: 'Harbour at dusk' })).toBeVisible();
    await expect(page.getByRole('img', { name: 'Boats moored in a harbour at dusk' })).toBeVisible();

    expect(await sameDocument(page)).toBe(false); // a full page load, not the empty viewer
});

// Holds /photos.json until the returned function is called; `edit` can change what it then delivers.
async function holdPhotos(page: Page, edit = (photos: { slug: string }[]) => photos): Promise<() => void> {
    let release = (): void => {};

    const held = new Promise<void>((r) => (release = r));

    await page.route('**/photos.json', async (route) => {
        await held;
        await route.fulfill({ json: edit(await (await route.fetch()).json()) });
    });

    return () => release();
}

for (const [again, name] of [
    [0, 'the same photo'],
    [2, 'another photo'],
] as const) {
    test(`open, back, open ${name} before /photos.json arrives leaves one working viewer`, async ({ page }) => {
        const release = await holdPhotos(page);
        await openGrid(page);
        await mark(page);
        await tiles(page).first().click();
        await expect(page).toHaveURL(/\/photos\/harbour-dusk$/);
        await page.goBack(); // does not wait for /photos.json
        await expect(page.locator('main[data-view=grid]')).not.toHaveAttribute('inert');
        await tiles(page).nth(again).click();
        await expect(page).toHaveURL(/\/photos\/.+/);

        release();

        const viewer = page.locator('main[data-view=photo]');
        await expect(viewer.locator('.viewer-track')).toHaveCount(1);
        await expect(viewer).toHaveAttribute('data-mode', 'fill'); // touch-action: none hangs on it
        await expect(viewer).toHaveAttribute('data-panels');
        await expect(page).toHaveTitle(
            again === 0 ? 'Harbour at dusk – Václav Vančura Photography' : 'Plain room – Václav Vančura Photography',
        );

        expect(await sameDocument(page)).toBe(true);
    });
}

test('a replaced start that fails does not orphan the viewer that replaced it', async ({ page }) => {
    const release = await holdPhotos(page, (photos) => photos.filter((p) => p.slug !== 'harbour-dusk'));

    await openGrid(page);
    await tiles(page).first().click();
    await expect(page).toHaveURL(/\/photos\/harbour-dusk$/);
    await page.goBack();
    await expect(page.locator('main[data-view=grid]')).not.toHaveAttribute('inert');
    await tiles(page).nth(2).click();
    await expect(page).toHaveURL(/\/photos\/plain-room$/);

    release();

    await expect(page.locator('.viewer-track')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/photos$/);
    await expect(page.locator('.viewer-track')).toHaveCount(0);
});

test('a photo page left before its viewer mounts does not keep its image over the next photo', async ({ page }) => {
    await openGrid(page);
    await tiles(page).first().click();
    await expect(page).toHaveTitle('Harbour at dusk – Václav Vančura Photography');

    const release = await holdPhotos(page);

    await page.reload();
    await mark(page);
    await page.goBack();
    await expect(page).toHaveURL(/\/photos$/);

    release();

    await expect(tiles(page)).toHaveCount(3);
    await expect(page).toHaveTitle('Photos – Václav Vančura Photography'); // the late start does not rename the grid
    await tiles(page).nth(2).click();
    await expect(page).toHaveTitle('Plain room – Václav Vančura Photography');
    await expect(page.locator('main[data-view=photo] > img')).toHaveCount(0);

    expect(await sameDocument(page)).toBe(true);
});

// Holds /photos.json until the returned function is called, then fails it with a 500.
async function failPhotosLate(page: Page): Promise<() => void> {
    let release = (): void => {};

    const held = new Promise<void>((r) => (release = r));

    await page.route('**/photos.json', async (route) => {
        await held;
        await route.fulfill({ status: 500 });
    });

    return () => release();
}

// Reload on the photo page (so the client has no static grid), with /photos.json held, then Back to the grid.
async function reloadOnPhotoThenBack(page: Page) {
    await openGrid(page);
    await tiles(page).first().click();
    await expect(page).toHaveURL(/\/photos\/harbour-dusk$/);

    const release = await failPhotosLate(page);

    await page.reload();
    await mark(page);
    await page.goBack();
    await expect(page).toHaveURL(/\/photos$/);

    return release;
}

test('a late /photos.json failure does not pull the visitor off the photo they went forward to', async ({ page }) => {
    const release = await reloadOnPhotoThenBack(page);

    await page.goForward();
    await expect(page).toHaveURL(/\/photos\/harbour-dusk$/);

    release();

    await page.waitForTimeout(500);
    await expect(page).toHaveURL(/\/photos\/harbour-dusk$/);

    expect(await sameDocument(page)).toBe(true);
});

test('a late /photos.json failure on the grid still loads the static /photos page', async ({ page }) => {
    const release = await reloadOnPhotoThenBack(page);
    const loaded = page.waitForEvent('load');

    release();

    await loaded;
    await expect(page).toHaveURL(/\/photos$/);

    expect(await sameDocument(page)).toBe(false);

    await expect(tiles(page)).toHaveCount(3);
});

test('Back, Forward, Back before the failure ends in exactly one full load of /photos', async ({ page }) => {
    const release = await reloadOnPhotoThenBack(page);

    await page.goForward();
    await page.goBack();
    await expect(page).toHaveURL(/\/photos$/);

    let loads = 0;

    page.on('load', () => loads++); // full loads only: history moves within a document do not fire it

    const loaded = page.waitForEvent('load');

    release();

    await loaded;
    await expect(tiles(page)).toHaveCount(3);
    await page.waitForTimeout(500);

    expect(loads).toBe(1);
});

// plain-room is the fixture's HDR photo: its grid files end in bbbbbbbb, its HDR files in aaaaaaaa.
test('an HDR photo shows its SDR files in the grid and its HDR files in the viewer', async ({ page }) => {
    const thumb = page.locator('main.grid a[data-slug=plain-room] img');
    const sdrOnly = async () => {
        await expect(thumb).toHaveAttribute('src', /-480-bbbbbbbb\.jpg$/);
        await expect(thumb).toHaveAttribute('srcset', /^(\S+-bbbbbbbb\.jpg \d+w(, )?){3}$/);
    };

    await openGrid(page);
    await sdrOnly(); // the static grid

    await page.goto('/photos/harbour-dusk');
    await expect(page.locator('[aria-live=polite]')).toBeAttached(); // the client listens for keys now
    await page.keyboard.press('ArrowUp');
    await expect(page).toHaveURL(/\/photos$/);
    await sdrOnly(); // the grid the client builds

    const hdrFile = page.waitForRequest(/plain-room-\d+-aaaaaaaa\.jpg$/); // the image itself has a blob: URL

    await thumb.click();
    await expect(page).toHaveURL(/\/photos\/plain-room$/);
    await hdrFile;
});
