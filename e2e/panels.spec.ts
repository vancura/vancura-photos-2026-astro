import { readFile } from 'node:fs/promises';
import { expect, type Page, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
    await page.route('https://img.vancura.photos/**', async (route) => {
        const slug = /img\.vancura\.photos\/(.+)-(?:\d+|og)-[0-9a-f]{8}\.jpg$/.exec(route.request().url())?.[1];

        if (!slug) {
            return route.abort();
        }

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
    await expect(page.locator('[data-panel=blurb]')).toBeHidden();
    await expect(page.locator('[data-panel=blurb]')).toBeHidden();
    await page.reload();
    await expect(page.locator('[aria-live=polite]')).toBeAttached();
    await expect(page.locator('[data-panel=blurb]')).toBeHidden();
    await page.keyboard.press('i');
    await expect(page.locator('[data-panel=title]')).toBeVisible();
    await expect(page.locator('[data-panel=camera]')).toBeVisible();
});

test('a tap on a panel leaves the panels shown', async ({ page }) => {
    await open(page, 'harbour-dusk');
    await page.locator('[data-panel=blurb]').click();
    await expect(page.locator('[data-panel=blurb]')).toBeVisible();
    await expect(page).toHaveURL(/\/photos\/harbour-dusk$/);
});

test('photo without blurb or camera data shows only the header and the title panel', async ({ page }) => {
    await open(page, 'ridge-pano');
    await expect(page.locator('[data-panel]')).toHaveCount(2);
    await expect(page.locator('[data-panel=site]')).toBeVisible();
    await expect(page.locator('[data-panel=title]')).toBeVisible();
});

/** The link to the grid in the header over the photo; the grid page's own header is hidden meanwhile. */
const gridLink = (page: Page) => page.locator('main[data-view=photo]').getByRole('link', { name: /All photos$/ });

test('the name in the header opens the grid without a page load', async ({ page }) => {
    await open(page, 'harbour-dusk');
    await page.evaluate(() => ((window as unknown as { kept: boolean }).kept = true));
    await gridLink(page).click();
    await expect(page).toHaveURL(/\/photos$/);

    expect(await page.evaluate(() => (window as unknown as { kept?: boolean }).kept)).toBe(true);
});

test('the header stays focusable while the panels are hidden, and shows on focus', async ({ page }) => {
    const width = async () => (await page.locator('[data-panel=site]').boundingBox())?.width ?? 0;

    await open(page, 'harbour-dusk');
    await page.keyboard.press('i');

    expect(await width()).toBeLessThan(2);

    await page.keyboard.press('Tab');
    await expect(gridLink(page)).toBeFocused();

    expect(await width()).toBeGreaterThan(1000);

    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/\/photos\/ridge-pano$/);
    await expect(gridLink(page)).toBeFocused();
});

test('the header the client builds is the same as the one on a photo page', async ({ page }) => {
    const header = () => page.locator('[data-panel=site]').evaluate((el) => [el.className, el.innerHTML]);

    await open(page, 'harbour-dusk');

    const onPhotoPage = await header();

    await page.goto('/photos');
    await page.locator('a[data-slug="harbour-dusk"]').click();
    await expect(page.locator('[aria-live=polite]')).toBeAttached();

    expect(await header()).toEqual(onPhotoPage);
});

for (const [width, name] of [
    [1280, 'VÁCLAV VANČURA PHOTOGRAPHY \u2191'],
    [320, 'VANČURA PHOTOS \u2191'],
] as const) {
    test(`the header is clear of the title and lets clicks between its links through at ${width}px`, async ({
        page,
    }) => {
        await page.setViewportSize({ width, height: 800 });
        await open(page, 'harbour-dusk');

        expect(await gridLink(page).innerText()).toContain(name);

        const at = await page.evaluate(() => {
            const rects = [...document.querySelectorAll('[data-panel=site] a, [data-panel=title]')].map((el) =>
                el.getBoundingClientRect(),
            );
            const [grid, dev, title] = rects;

            if (!grid || !dev || !title) {
                throw new Error('the header or the title is not rendered');
            }

            return {
                heights: [grid.height, dev.height],
                clear: Math.max(grid.bottom, dev.bottom) <= title.top && grid.right < dev.left,
                between: document.elementFromPoint((grid.right + dev.left) / 2, 24)?.closest('[data-panel]') ?? null,
            };
        });

        expect(at).toEqual({ heights: [40, 40], clear: true, between: null });
    });
}

test('the header stays in place while a drag to another photo takes the title along', async ({ page }) => {
    const left = async (name: string) => (await page.locator(`[data-panel=${name}]`).boundingBox())?.x;

    await open(page, 'harbour-dusk');
    await page.mouse.move(700, 400);
    await page.mouse.down();
    await page.mouse.move(500, 400, { steps: 5 });

    expect(await left('title')).toBeLessThan(-100);
    expect(await left('site')).toBe(0);

    await page.mouse.up();
});

test('the title is read once and follows the photo', async ({ page }) => {
    await open(page, 'harbour-dusk');
    await expect(page.getByRole('heading', { name: 'Harbour at dusk', exact: true })).toHaveCount(1);
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('heading', { name: 'Ridge panorama', exact: true })).toHaveCount(1);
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

        for (let i = 0; i < boxes.length; i++) {
            for (let j = i + 1; j < boxes.length; j++) {
                const a = boxes[i];
                const c = boxes[j];

                if (!a || !c) {
                    continue;
                }

                const apart = a.r <= c.l || c.r <= a.l || a.b <= c.t || c.b <= a.t;

                expect(apart, `panel ${i} vs ${j}`).toBe(true);
            }
        }
    });
}

test('hidden panels keep the title heading', async ({ page }) => {
    await open(page, 'harbour-dusk');
    await page.keyboard.press('i');
    await expect(page.locator('[aria-live=polite]')).toHaveText('Info hidden. Press I to show.');
    await expect(page.getByRole('heading', { level: 1, name: 'Harbour at dusk', exact: true })).toHaveCount(1);

    expect((await page.locator('[data-panel=title]').boundingBox())?.width ?? 0).toBeLessThan(2);

    await page.keyboard.press('i');
    await expect(page.locator('[aria-live=polite]')).toHaveText('');
});

const hidePanelsBeforeLoad = (page: Page) => page.addInitScript(() => localStorage.setItem('panels-visible', 'false'));

test('panels stored as hidden are hidden before the client script runs', async ({ page }) => {
    await hidePanelsBeforeLoad(page);
    await page.route('**/_astro/*.js', (route) => route.abort());
    await page.goto('/photos/harbour-dusk');
    await expect(page.locator('[data-panel=blurb]')).toBeHidden();

    expect((await page.locator('[data-panel=title]').boundingBox())?.width ?? 0).toBeLessThan(2);
});

test('blocked storage leaves the panels visible and throws nothing', async ({ page }) => {
    const errors: string[] = [];

    page.on('pageerror', (e) => errors.push(e.message));

    await page.addInitScript(() =>
        Object.defineProperty(window, 'localStorage', {
            get: () => {
                throw new DOMException('denied', 'SecurityError');
            },
        }),
    );

    await open(page, 'harbour-dusk');
    await expect(page.locator('[data-panel=blurb]')).toBeVisible();

    expect(errors).toEqual([]);
});

test('stored-hidden panels come back when the viewer cannot start', async ({ page }) => {
    await hidePanelsBeforeLoad(page);
    await page.route('**/photos.json', (route) => route.fulfill({ status: 500 }));
    await page.goto('/photos/harbour-dusk');
    await expect(page.locator('[data-panel=blurb]')).toBeVisible();
});

test('a page that loads with the panels hidden announces how to show them', async ({ page }) => {
    await hidePanelsBeforeLoad(page);
    await open(page, 'harbour-dusk');
    await expect(page.locator('[aria-live=polite]')).toHaveText('Info hidden. Press I to show.');
});

test('the hint at load does not replace the failure message', async ({ page }) => {
    await hidePanelsBeforeLoad(page);
    await page.route('https://img.vancura.photos/harbour-dusk-*', (route) => route.fulfill({ status: 404 }));
    await open(page, 'harbour-dusk');
    await page.waitForTimeout(1000); // longer than the hint waits
    await expect(page.locator('[aria-live=polite]')).toHaveText('This photo could not be loaded.');
});

test('a drag across a panel selects no text, and leaves the panels shown', async ({ page }) => {
    await open(page, 'harbour-dusk');

    const blurb = page.locator('[data-panel=blurb]');
    const box = await blurb.boundingBox();

    if (!box) {
        throw new Error('no blurb');
    }

    const y = box.y + box.height / 2;

    await page.mouse.move(box.x + 20, y);
    await page.mouse.down();
    await page.mouse.move(box.x + 120, y, { steps: 5 });

    expect(await page.evaluate(() => getSelection()?.toString())).toBe('');

    await page.mouse.up();
    await expect(blurb).toBeVisible();
});

test('hiding the panels moves focus off a blurb link', async ({ page }) => {
    await open(page, 'harbour-dusk');

    await page.locator('[data-panel=blurb]').evaluate((el) => {
        el.innerHTML = '<a href="/contact">Contact</a>';
        el.querySelector('a')?.focus();
    });

    await page.keyboard.press('i');
    await expect(page.locator('[data-panel=blurb]')).toBeHidden();
    await expect(page.locator('main[data-view=photo]')).toBeFocused();
});

test('an arrow key moves focus off a blurb link to the photo view', async ({ page }) => {
    await open(page, 'harbour-dusk');

    await page.locator('[data-panel=blurb]').evaluate((el) => {
        el.innerHTML = '<a href="/contact">Contact</a>';
        el.querySelector('a')?.focus();
    });

    await expect(page.getByRole('link', { name: 'Contact' })).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/\/photos\/ridge-pano$/);
    await expect(page.locator('main[data-view=photo]')).toBeFocused();
});

test('a viewer that starts late moves focus off a blurb link to the photo view', async ({ page }) => {
    let release = () => {};

    const held = new Promise<void>((resolve) => {
        release = resolve;
    });

    await page.route('**/photos.json', async (route) => {
        await held;
        await route.continue();
    });

    await page.goto('/photos/harbour-dusk');

    await page.locator('[data-panel=blurb]').evaluate((el) => {
        el.innerHTML = '<a href="/contact">Contact</a>';
        el.querySelector('a')?.focus();
    });

    await expect(page.getByRole('link', { name: 'Contact' })).toBeFocused();
    await expect(page.locator('[aria-live=polite]')).not.toBeAttached();

    release();

    await expect(page.locator('[aria-live=polite]')).toBeAttached();
    await expect(page.locator('main[data-view=photo]')).toBeFocused();
});

test('a long blurb does not squeeze the camera panel on a landscape phone', async ({ page }) => {
    await page.setViewportSize({ width: 667, height: 375 });
    await open(page, 'harbour-dusk');

    const camera = page.locator('[data-panel=camera]');
    const before = await camera.boundingBox();

    await page.locator('[data-panel=blurb]').evaluate((el) => {
        el.textContent = 'A long caption that wraps. '.repeat(10);
    });

    expect(before).not.toBeNull();
    expect(await camera.boundingBox()).toEqual(before);
});

test('the camera panel stays bottom right on a photo without a blurb', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page, 'harbour-dusk');
    await page.locator('[data-panel=blurb]').evaluate((el) => el.remove());

    const camera = await page.locator('[data-panel=camera]').boundingBox();

    expect(camera && [camera.x + camera.width, camera.y + camera.height]).toEqual([1280, 798]); // 2 px up: mb-0.5 on `bottom`
});

test('a photo opens out of its tile in 300 ms, and the panels wait until it has', async ({ page }) => {
    await page.goto('/photos');
    await page.evaluate(() => {
        const start = document.startViewTransition.bind(document);

        document.startViewTransition = (update?: ViewTransitionUpdateCallback) => {
            const t = start(update);

            void t.ready.then(() => {
                const title = document.querySelector('main[data-view=photo] [data-panel=title]');

                document.body.dataset['opacityWhileOpening'] = title ? getComputedStyle(title).opacity : 'no title';

                const durations = document
                    .getAnimations()
                    .map((a) => a.effect)
                    .filter((e) => e instanceof KeyframeEffect && e.pseudoElement?.startsWith('::view-transition'))
                    .map((e) => e?.getTiming().duration);

                document.body.dataset['durations'] = [...new Set(durations)].join();
            });

            return t;
        };
    });

    await page.locator('a[data-slug="harbour-dusk"]').click();
    await expect(page.locator('body')).toHaveAttribute('data-opacity-while-opening', '0');
    await expect(page.locator('body')).toHaveAttribute('data-durations', '300');

    for (const panel of await page.locator('main[data-view=photo] [data-panel]').all()) {
        await expect(panel).toHaveCSS('opacity', '1');
    }
});

test('the panels also wait when a photo is opened while another is still closing', async ({ page }) => {
    await open(page, 'harbour-dusk');

    const opening = await page.evaluate(async () => {
        const html = document.documentElement;

        dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));

        while (html.dataset['show'] !== 'grid') {
            await new Promise(requestAnimationFrame);
        }

        document.querySelector<HTMLElement>('main[data-view=grid] a')?.click();
        await new Promise((resolve) => setTimeout(resolve, 100)); // the closing one has been cut short by now

        return 'opening' in html.dataset;
    });

    expect(opening).toBe(true);

    await expect(page.locator('html')).not.toHaveAttribute('data-opening');
});

test('a scrolled blurb stays where it is while it fades out', async ({ page }) => {
    await open(page, 'harbour-dusk');

    const scrolled = await page.locator('[data-panel=blurb]').evaluate((el) => {
        el.innerHTML = '<p>Line</p>'.repeat(40);
        el.scrollTop = 200;

        dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true }));

        return [...document.querySelectorAll('.panel-ghost *')].map((e) => e.scrollTop).filter(Boolean);
    });

    expect(scrolled).toEqual([200]);
});

/** What the panels show right after an arrow key: the old ones on their way out, and the opacity of the new title. */
const afterArrow = (page: Page) =>
    page.evaluate(() => {
        dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true }));

        const title = document.querySelector('main[data-view=photo] [data-panel=title] h1');

        return {
            old: [...document.querySelectorAll('.panel-ghost h1')].map((h) => h.textContent),
            title: title?.textContent,
            opacity: title ? getComputedStyle(title).opacity : null,
        };
    });

test('changing the photo fades the old panels out, then the new ones in', async ({ page }) => {
    await open(page, 'harbour-dusk');

    expect(await afterArrow(page)).toEqual({ old: ['Harbour at dusk'], title: 'Ridge panorama', opacity: '0' });

    await expect(page.locator('.panel-ghost')).toHaveCount(0);
    await expect(page.locator('[data-panel=title]')).toHaveCSS('opacity', '1');
});

// Only Harbour at dusk has a blurb and camera settings, which trail with the date.
for (const [key, from, sign, trailing] of [
    ['ArrowRight', 'harbour-dusk', 1, 1],
    ['ArrowLeft', 'ridge-pano', -1, 3],
] as const) {
    test(`${key}: the panels drift the way the photo goes, the date after the title`, async ({ page }) => {
        await open(page, from);

        const drift = await page.evaluate(
            ([k, s]) => {
                dispatchEvent(new KeyboardEvent('keydown', { key: k, cancelable: true }));

                const animations = document.getAnimations();
                const root = document.querySelector('main[data-view=photo]');

                /** How far the elements are towards where the new photo comes from, `ms` after the key. */
                const at = (ms: number, selector: string): number[] => {
                    for (const a of animations) {
                        a.pause();
                        a.currentTime = ms;
                    }

                    return [...(root?.querySelectorAll(selector) ?? [])].map(
                        (el) => parseFloat(getComputedStyle(el).translate) * s || 0,
                    );
                };

                return {
                    oldTitle: at(100, '.panel-ghost h1'),
                    oldDate: at(100, '.panel-ghost time'),
                    title: at(200, '[data-panel=title] h1'),
                    late: at(200, '[data-panel=title] time, [data-panel=blurb], [data-panel=camera]'),
                };
            },
            [key, sign] as const,
        );

        expect(drift.oldTitle[0]).toBeLessThan(drift.oldDate[0] ?? NaN);
        expect(drift.oldDate[0]).toBeLessThan(0);
        expect(drift.title[0]).toBeGreaterThan(0);
        expect(drift.title[0]).toBeLessThan(24);
        expect(drift).toMatchObject({ late: Array(trailing).fill(24) });
    });
}

test('reduced motion: changing the photo changes the panels at once', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, 'harbour-dusk');

    expect(await afterArrow(page)).toEqual({ old: [], title: 'Ridge panorama', opacity: '1' });
});

test('black panels are set per photo, top and bottom apart, and turn white on a fitted photo', async ({ page }) => {
    const look = (name: string) =>
        page.locator(`main[data-view=photo] [data-panel=${name}]`).evaluate((el) => {
            const { color, textShadow } = getComputedStyle(el);

            return `${color} ${textShadow === 'none' ? 'plain' : 'shadow'}`;
        });
    const black = 'rgb(0, 0, 0) plain';
    const white = 'rgb(255, 255, 255) shadow';

    // The static page has them as published; the client gets them from /photos.json.
    await page.route('**/photos.json', async (route) => {
        const photos = (await (await route.fetch()).json()) as { slug: string }[];

        return route.fulfill({
            json: photos.map((p) => (p.slug === 'harbour-dusk' ? { ...p, top_panel_black: true } : p)),
        });
    });

    await open(page, 'harbour-dusk');
    await expect.poll(() => look('site')).toBe(black);
    await expect.poll(() => look('title')).toBe(black);
    expect(await look('blurb')).toBe(white);
    expect(await look('camera')).toBe(white);

    await page.mouse.click(640, 360); // fit
    await expect.poll(() => look('title')).toBe(white);
    await page.mouse.click(640, 360);
    await expect.poll(() => look('title')).toBe(black);

    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/\/photos\/ridge-pano$/);
    await expect.poll(() => look('site')).toBe(white);
    await expect.poll(() => look('title')).toBe(white);
});
