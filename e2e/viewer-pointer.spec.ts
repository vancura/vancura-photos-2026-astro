import { readFile } from 'node:fs/promises';
import { expect, type Page, test } from '@playwright/test';
import sharp from 'sharp';
import { TAP_MAX_PX } from '../src/client/viewer/gestures';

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

/** The browser's own cursor behind the drawn one, which names it: the last in the list. */
const cursorAt = (page: Page, x: number, y: number) =>
    page.evaluate(
        ([px, py]) => {
            const el = document.elementFromPoint(px ?? 0, py ?? 0);
            return el ? getComputedStyle(el).cursor.split(', ').at(-1) : null;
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

    expect(await cursorAt(page, W / 2, H / 2)).toBe('zoom-out');

    await page.mouse.click(W * 0.1, H / 2);
    await expect(page.locator('.animating')).toHaveCount(0);
    await expect(page).toHaveURL(/\/photos\/harbour-dusk$/);
});

test('the centre cursor shows what a click does, also after a key toggled the mode', async ({ page }) => {
    await open(page, 'harbour-dusk');

    expect(await cursorAt(page, W / 2, H / 2)).toBe('zoom-out'); // before the mouse has moved

    await page.mouse.click(W / 2, H / 2);

    expect(await cursorAt(page, W / 2, H / 2)).toBe('zoom-in');

    await settled(page); // a toggle still running ignores the next one
    await page.keyboard.press('f');

    expect(await cursorAt(page, W / 2, H / 2)).toBe('zoom-out');
});

test('the edge cursor goes away when a key reaches the last photo', async ({ page }) => {
    await open(page, 'ridge-pano');
    await page.mouse.move(W * 0.9, H / 2);

    expect(await cursorAt(page, W * 0.9, H / 2)).toBe('e-resize');

    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/\/photos\/plain-room$/);
    await settled(page);

    expect(await cursorAt(page, W * 0.9, H / 2)).toBe('auto');
});

for (const [name, dx, dy] of [
    ['sideways', -100, 0],
    ['down', 0, 100],
] as const) {
    test(`a drag ${name} shows a grabbing hand, over the panels too, until it ends`, async ({ page }) => {
        await open(page, 'harbour-dusk');

        const x = W * 0.6;
        const y = H * 0.4;
        const title = page.getByRole('heading', { name: 'Harbour at dusk' });
        const titleCursor = () => title.evaluate((el) => getComputedStyle(el).cursor.split(', ').at(-1));

        await page.mouse.move(x, y);
        await page.mouse.down();

        expect(await cursorAt(page, x, y)).toBe('zoom-out');

        await page.mouse.move(x + dx, y + dy, { steps: 5 });

        expect(await cursorAt(page, x + dx, y + dy)).toBe('grabbing');
        expect(await titleCursor()).toBe('grabbing');

        await page.mouse.move(x, y); // let go where it began, or it would be a swipe
        await page.mouse.up();
        await settled(page);

        expect(await cursorAt(page, x, y)).toBe('zoom-out');
        expect(await titleCursor()).toBe('zoom-out');
    });
}

test('each cursor is drawn, sharp on a 2x display too, and there before its first use', async ({ page }) => {
    await open(page, 'harbour-dusk');

    for (const name of ['zoom-in', 'zoom-out', 'w-resize', 'e-resize', 'grabbing']) {
        const drawn = await page.locator('main[data-view=photo]').evaluate(async (el, cursor) => {
            el.dataset['cursor'] = cursor;

            const value = getComputedStyle(el).cursor;
            const widths = [];

            for (const [, src] of value.matchAll(/url\("([^"]+)"\)/g)) {
                const img = new Image();
                img.src = src ?? '';
                await img.decode();
                widths.push(src?.startsWith('data:') ? img.naturalWidth : 'fetched');
            }

            return { widths, end: value.slice(value.lastIndexOf(')') + 1) };
        }, name);

        expect(drawn).toEqual({ widths: [32, 64], end: ` 16 16, ${name}` });
    }
});

test('Back during a drag does not leave the grabbing hand on the next photo', async ({ page }) => {
    await page.goto('/photos');
    await page.locator('a[data-slug=harbour-dusk]').click();
    await expect(page.locator('main[data-mode=fill]')).toBeAttached();
    await settled(page);
    await page.mouse.move(W / 2, H / 2);
    await page.mouse.down();
    await page.mouse.move(W / 2 - 100, H / 2, { steps: 5 });
    await page.goBack();
    await expect(page.locator('main[data-mode]')).toHaveCount(0);

    expect(await page.locator('main[data-view=photo]').evaluate((el) => getComputedStyle(el).cursor)).toMatch(
        /, auto$/,
    );
});

test('a click on a panel zooms the photo, and the cursor says so', async ({ page }) => {
    await open(page, 'harbour-dusk');

    const title = page.locator('[data-panel=title]');

    // Wide enough to reach out of the edge zone.
    await title.evaluate((el) => (el.style.width = '640px'));

    await page.mouse.move(W * 0.4, 80);

    expect(await cursorAt(page, W * 0.4, 80)).toBe('zoom-out');
    expect(
        await page.evaluate(
            ([x, y]) => document.elementFromPoint(x ?? 0, y ?? 0)?.closest('[data-panel]') instanceof Element,
            [W * 0.4, 80],
        ),
    ).toBe(true);

    await page.mouse.click(W * 0.4, 80);

    expect(await mode(page)).toBe('fit');
});

test('mouse drag left goes to the next photo', async ({ page }) => {
    await open(page, 'harbour-dusk');
    await page.mouse.move(W * 0.7, H / 2);
    await page.mouse.down();
    await page.mouse.move(W * 0.4, H / 2, { steps: 5 });
    await page.mouse.up();
    await expect(page).toHaveURL(/\/photos\/ridge-pano$/);
});

test('mouse drag down opens grid', async ({ page }) => {
    await open(page, 'harbour-dusk');
    await page.mouse.move(W / 2, H * 0.3);
    await page.mouse.down();
    await page.mouse.move(W / 2, H * 0.8, { steps: 5 });

    // The drag crosses the page without selecting panel text.
    expect(await page.evaluate(() => getSelection()?.toString())).toBe('');

    await page.mouse.up();
    await expect(page).toHaveURL(/\/photos$/);
});

const viewerY = (page: Page) =>
    page.locator('main[data-view=photo]').evaluate((el) => Math.round(el.getBoundingClientRect().y));
const gridTile = (page: Page, slug: string) => page.locator(`main[data-view=grid] a[data-slug="${slug}"]`);

/** Presses on the photo and drags it down by `dy`, without letting go. */
async function pullDown(page: Page, dy: number) {
    await page.mouse.move(W / 2, H * 0.3);
    await page.mouse.down();
    await page.mouse.move(W / 2, H * 0.3 + dy, { steps: 5 });
}

test('dragging down pulls the photo off the grid, and a short drag springs back', async ({ page }) => {
    await open(page, 'harbour-dusk');
    await pullDown(page, 60);

    expect(await viewerY(page)).toBe(57); // the first 3 px only tell the direction

    // The real grid is behind it, to look at only.
    await expect(gridTile(page, 'harbour-dusk')).toBeVisible();
    await expect(gridTile(page, 'harbour-dusk')).toBeInViewport();
    await expect(page.locator('main[data-view=grid]')).toHaveAttribute('inert');

    await page.waitForTimeout(200); // slower than a flick
    await page.mouse.up();
    await settled(page);

    expect(await viewerY(page)).toBe(0);

    await expect(gridTile(page, 'harbour-dusk')).toBeHidden();
    await expect(page).toHaveURL(/\/photos\/harbour-dusk$/);
});

test('a photo opened after a drag down to the grid is back in place', async ({ page }) => {
    await open(page, 'harbour-dusk');
    await pullDown(page, H / 2);
    await page.mouse.up();
    await expect(page).toHaveURL(/\/photos$/);
    await settled(page);
    await expect(gridTile(page, 'harbour-dusk')).toBeFocused();
    await gridTile(page, 'ridge-pano').click();
    await expect(page).toHaveURL(/\/photos\/ridge-pano$/);
    await expect(page.locator('main[data-view=photo][data-mode]')).toBeVisible();
    await settled(page);

    expect(await viewerY(page)).toBe(0);

    await expect(gridTile(page, 'harbour-dusk')).toBeHidden();
});

for (const from of ['its own page', 'the grid']) {
    test(`letting go of a drag down shows the grid without a transition, photo opened from ${from}`, async ({
        page,
    }) => {
        await page.goto(from === 'the grid' ? '/photos' : '/photos/harbour-dusk');

        if (from === 'the grid') {
            await gridTile(page, 'harbour-dusk').click();
        }

        await expect(page.locator('main[data-view=photo][data-mode]')).toBeVisible();
        await settled(page);
        await page.evaluate(() => {
            document.startViewTransition = () => {
                throw new Error('a view transition started');
            };
        });

        const errors: Error[] = [];

        page.on('pageerror', (e) => errors.push(e));

        await pullDown(page, H / 2);
        await page.mouse.up();
        await expect(page).toHaveURL(/\/photos$/);
        await expect(gridTile(page, 'harbour-dusk')).toBeFocused();
        await expect(page.locator('main[data-view=photo]')).toBeHidden();

        expect(errors).toEqual([]);
    });
}

/** Opens a photo from the grid, with the home page before the grid in the history. */
async function openFromGrid(page: Page) {
    await page.goto('/');
    await page.goto('/photos');
    await gridTile(page, 'harbour-dusk').click();
    await expect(page.locator('main[data-view=photo][data-mode]')).toBeVisible();
    await settled(page);
}

test('a photo let go after a drag down slides on off the bottom', async ({ page }) => {
    await openFromGrid(page);
    await pullDown(page, H / 2);

    // Where the viewer is in every frame until the grid takes over.
    const frames = page.evaluate(
        () =>
            new Promise<number[]>((resolve) => {
                const ys: number[] = [];
                const sample = (): void => {
                    const root = document.querySelector('main[data-view=photo]');

                    if (!root || document.documentElement.dataset['show'] === 'grid') {
                        return resolve(ys);
                    }

                    ys.push(root.getBoundingClientRect().y);
                    requestAnimationFrame(sample);
                };

                sample();
            }),
    );

    await page.mouse.up();

    const ys = await frames;

    expect(ys[0]).toBe(H / 2 - 3);
    expect(ys.at(-1)).toBeGreaterThan(H + 50); // the gradient on top of it is out of sight too
    expect(ys).toEqual([...ys].sort((a, b) => a - b)); // never jumps back up

    await expect(page).toHaveURL(/\/photos$/);
    await expect(gridTile(page, 'harbour-dusk')).toBeFocused();
});

test('a gradient on top of a pulled-down photo darkens the grid behind it', async ({ page }) => {
    await open(page, 'harbour-dusk');
    // Plain white in place of the grid, to read the gradient off it.
    await page.addStyleTag({ content: '.grid-shade { background: #fff !important; opacity: 1 !important }' });
    await pullDown(page, 203);

    const { data, info } = await sharp(await page.screenshot({ clip: { x: W / 2, y: 0, width: 1, height: 200 } }))
        .greyscale()
        .raw()
        .toBuffer({ resolveWithObject: true });
    const at = (y: number) => (data[y * info.width * info.channels] ?? 0) / 255;

    expect(at(135)).toBe(1); // the photo starts at 200, the gradient 60 px above it
    expect(at(170)).toBeCloseTo(0.6, 1);
    expect(at(199)).toBeCloseTo(0.2, 1);
});

test('Esc while a released photo slides away goes to the grid once', async ({ page }) => {
    await openFromGrid(page);
    await pullDown(page, H / 2);
    await page.mouse.up();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500); // past the end of the slide
    await expect(page).toHaveURL(/\/photos$/);
    await expect(gridTile(page, 'harbour-dusk')).toBeFocused();
});

for (const how of ['a press on the photo', 'an arrow key']) {
    test(`${how} while a released photo slides away does not bring it back`, async ({ page }) => {
        await openFromGrid(page);
        await pullDown(page, H / 3);
        await page.mouse.up();

        if (how === 'an arrow key') {
            await page.keyboard.press('ArrowRight');
        } else {
            await page.mouse.click(W / 2, H * 0.98);
        }

        await expect(page).toHaveURL(/\/photos$/);
        await expect(gridTile(page, 'harbour-dusk')).toBeFocused();
        await page.waitForTimeout(500); // past the end of the slide
        await expect(page).toHaveURL(/\/photos$/); // once, not one step further back
        await expect(page.locator('main[data-view=photo]')).toBeHidden();
    });
}

for (const [name, dy] of [
    ['down', 100],
    ['up', -300],
] as const) {
    test(`Esc while a short drag ${name} springs back closes the photo from its place`, async ({ page }) => {
        await openFromGrid(page);
        await page.evaluate(() => {
            const start = document.startViewTransition.bind(document);

            document.startViewTransition = (update?: ViewTransitionUpdateCallback) => {
                const y = document.querySelector('main[data-view=photo]')?.getBoundingClientRect().y;

                document.body.dataset['closedFrom'] = String(y);

                return start(update);
            };
        });
        await page.mouse.move(W / 2, H / 2);
        await page.mouse.down();
        await page.mouse.move(W / 2, H / 2 + dy, { steps: 5 });
        await page.waitForTimeout(700); // slower than a flick
        await page.mouse.up();
        await page.keyboard.press('Escape');
        await expect(page.locator('body')).toHaveAttribute('data-closed-from', '0');
        await expect(page).toHaveURL(/\/photos$/);
    });
}

test('reduced motion: a photo let go after a drag down is gone at once', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, 'harbour-dusk');
    await pullDown(page, H / 2);
    await page.mouse.up();

    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);

    await expect(page).toHaveURL(/\/photos$/);
});

test('dragging up resists, shows nothing behind the photo and springs back', async ({ page }) => {
    await openFromGrid(page);
    await page.mouse.move(W / 2, H * 0.8);
    await page.mouse.down();
    await page.mouse.move(W / 2, H * 0.8 - 310, { steps: 5 });

    expect(await viewerY(page)).toBe(-98); // 307 px (the first 3 only tell the direction) slowed towards a fifth of the height

    await expect(gridTile(page, 'harbour-dusk')).toBeHidden(); // not even built or drawn for a drag that only goes up
    await page.mouse.up();

    expect(await page.locator('main[data-view=photo]').evaluate((el) => el.getAnimations().length)).toBe(1);

    await settled(page);

    expect(await viewerY(page)).toBe(0);

    await expect(page).toHaveURL(/\/photos\/harbour-dusk$/);
});

/** How far back the grid is: its size (1 = normal) and how black it is (0 = not at all). */
const gridDepth = (page: Page) =>
    page.evaluate(() => {
        const grid = document.querySelector('main[data-view=grid]');
        const shade = document.querySelector('.grid-shade');

        return {
            scale: grid ? new DOMMatrix(getComputedStyle(grid).transform).a : null,
            shade: shade ? Number(getComputedStyle(shade).opacity) : 0,
        };
    });

test('the grid comes forward as the photo is dragged down, and goes back when it is let go early', async ({ page }) => {
    await openFromGrid(page);
    await pullDown(page, 60);

    const far = await gridDepth(page);

    // Just off the furthest back: 92% of the size, a third visible.
    expect(far.scale).toBeCloseTo(0.926, 2);
    expect(far.shade).toBeCloseTo(0.62, 1);

    await page.mouse.move(W / 2, H * 0.8, { steps: 5 });

    const near = await gridDepth(page);

    expect(near.scale).toBeGreaterThan(far.scale ?? 1);
    expect(near.scale).toBeLessThan(1);
    expect(near.shade).toBeLessThan(0.4);

    await page.mouse.move(W / 2, H * 0.3 + 100, { steps: 5 });
    await page.waitForTimeout(250); // slower than a flick

    // Every frame of the slide back: the grid only ever moves away.
    const shades = page.evaluate(
        () =>
            new Promise<number[]>((resolve) => {
                const seen: number[] = [];
                const sample = (): void => {
                    const shade = document.querySelector('.grid-shade');

                    if (!shade) {
                        return resolve(seen);
                    }

                    seen.push(Number(getComputedStyle(shade).opacity));
                    requestAnimationFrame(sample);
                };

                sample();
            }),
    );

    await page.mouse.up();

    const seen = await shades;

    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    expect(seen.at(-1)).toBeCloseTo(0.67, 1);

    await expect(gridTile(page, 'harbour-dusk')).toBeHidden();

    expect(await gridDepth(page)).toEqual({ scale: 1, shade: 0 });
});

test('the grid is at its normal size and brightness after a drag down', async ({ page }) => {
    await openFromGrid(page);
    await pullDown(page, H / 2);
    await page.mouse.up();
    await expect(page).toHaveURL(/\/photos$/);
    await expect(gridTile(page, 'harbour-dusk')).toBeFocused();

    expect(await gridDepth(page)).toEqual({ scale: 1, shade: 0 });
});

test('dragging up with a mouse brings hidden panels back', async ({ page }) => {
    const viewer = page.locator('main[data-view=photo]');

    await open(page, 'harbour-dusk');
    await page.keyboard.press('i');
    await expect(viewer).toHaveAttribute('data-panels', 'hidden');

    await page.mouse.move(W / 2, H * 0.8);
    await page.mouse.down();
    await page.mouse.move(W / 2, H * 0.3, { steps: 5 });
    await page.mouse.up();
    await expect(viewer).toHaveAttribute('data-panels', 'shown');
    await settled(page);

    expect(await viewerY(page)).toBe(0);
});

test('a drag down that drifts sideways stays a drag down', async ({ page }) => {
    await open(page, 'harbour-dusk');
    await pullDown(page, 100);
    await page.mouse.move(W / 2 - 400, H * 0.3 + 100, { steps: 8 });

    expect(await viewerY(page)).toBe(97);
    expect(await slotX(page)).toBe(0);

    await page.waitForTimeout(250); // slower than a flick
    await page.mouse.up();
    await settled(page);

    expect(await viewerY(page)).toBe(0);

    await expect(page).toHaveURL(/\/photos\/harbour-dusk$/);
});

test('a sideways drag that drifts down stays sideways', async ({ page }) => {
    await open(page, 'harbour-dusk');
    await page.mouse.move(W * 0.8, H * 0.2);
    await page.mouse.down();
    await page.mouse.move(W * 0.8 - 100, H * 0.2, { steps: 5 });
    await page.mouse.move(W * 0.8 - 100, H * 0.9, { steps: 8 });

    expect(await viewerY(page)).toBe(0);
    expect(await slotX(page)).toBe(-97);

    await page.waitForTimeout(250); // slower than a flick
    await page.mouse.up();
    await settled(page);

    expect(await slotX(page)).toBe(0);

    await expect(page).toHaveURL(/\/photos\/harbour-dusk$/);
});

test('the photo follows a drag from the first few pixels', async ({ page }) => {
    await open(page, 'harbour-dusk');
    await page.mouse.move(W * 0.7, H / 2);
    await page.mouse.down();

    const xs: number[] = [];

    for (const dx of [2, 4, 6, 8, 10, 12]) {
        await page.mouse.move(W * 0.7 - dx, H / 2);
        xs.push(await slotX(page));
    }

    expect(xs).toEqual([0, -1, -3, -5, -7, -9]);
});

for (const [name, dx, dy] of [
    ['sideways', 7, 0],
    ['down', 0, 7],
] as const) {
    test(`a tap that wobbles ${name} is still a tap`, async ({ page }) => {
        await open(page, 'harbour-dusk');
        await page.mouse.move(W * 0.9, H / 2);
        await page.mouse.down();
        await page.mouse.move(W * 0.9 + dx, H / 2 + dy);
        await page.mouse.up();

        await expect(page).toHaveURL(/\/photos\/ridge-pano$/);
        await settled(page);

        expect(await viewerY(page)).toBe(0);
        expect(await slotX(page)).toBe(0);
    });
}

test('a tap that wobbles down does not build the grid, a drag down does', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' }); // or the glimpse (grid-glimpse.spec.ts) builds it
    await open(page, 'harbour-dusk');
    await page.mouse.move(W / 2, H / 2);
    await page.mouse.down();
    await page.mouse.move(W / 2, H / 2 + 9);

    expect(await viewerY(page)).toBe(6); // the photo follows all the same

    await page.mouse.up();
    await settled(page);

    expect(await mode(page)).toBe('fit');

    await expect(page.locator('main[data-view=grid]')).toHaveCount(0);

    await pullDown(page, 12);
    await expect(gridTile(page, 'harbour-dusk')).toBeVisible();
    await page.mouse.up();
});

test('a drag that comes back to where it started is not a tap', async ({ page }) => {
    await open(page, 'harbour-dusk');
    await page.mouse.move(W * 0.9, H / 2);
    await page.mouse.down();
    await page.mouse.move(W * 0.9 - 40, H / 2);
    await page.mouse.move(W * 0.9, H / 2);
    await page.mouse.up();
    await settled(page);

    await expect(page).toHaveURL(/\/photos\/harbour-dusk$/);
});

test('a drag crosses from down to up without stopping or taking the grid away', async ({ page }) => {
    await open(page, 'harbour-dusk');
    await pullDown(page, 60);

    expect(await viewerY(page)).toBe(57);

    await page.locator('.grid-shade').evaluate((el) => el.setAttribute('data-same', ''));

    const ys: number[] = [];

    for (const dy of [20, 15, 10, 5, 0, -5, -10]) {
        await page.mouse.move(W / 2, H * 0.3 + dy);
        ys.push(await viewerY(page));
    }

    // Moves by about 5 px with every 5 px of the pointer, also around zero.
    expect(ys).toEqual([17, 12, 7, 2, -3, -8, -12]);

    await page.mouse.move(W / 2, H * 0.3 + 60);

    await expect(page.locator('.grid-shade[data-same]')).toBeAttached();

    await page.mouse.up();
});

const panelOpacity = (page: Page) =>
    page
        .locator('main[data-view=photo] [data-panel]')
        .evaluateAll((els) => els.map((el) => Number(getComputedStyle(el).opacity)));

for (const [name, dx, dy] of [
    ['past the first photo', 300, 0],
    ['up', 0, -300],
] as const) {
    test(`the panels fade while dragging ${name}, and come back`, async ({ page }) => {
        await open(page, 'harbour-dusk');
        await page.mouse.move(W / 2, H * 0.7);
        await page.mouse.down();
        await page.mouse.move(W / 2 + dx, H * 0.7 + dy, { steps: 5 });

        for (const opacity of await panelOpacity(page)) {
            expect(opacity).toBeGreaterThan(0.1);
            expect(opacity).toBeLessThan(0.6);
        }

        await page.mouse.up();
        await expect.poll(() => panelOpacity(page)).toEqual([1, 1, 1, 1]);
    });
}

test('the panels do not fade while dragging to another photo or down', async ({ page }) => {
    await open(page, 'harbour-dusk');
    await page.mouse.move(W * 0.7, H * 0.5);
    await page.mouse.down();
    await page.mouse.move(W * 0.4, H * 0.5, { steps: 5 });

    expect(await panelOpacity(page)).toEqual([1, 1, 1, 1]);

    await page.keyboard.press('Space');
    await page.mouse.up();
    await settled(page);
    await pullDown(page, H / 2);

    expect(await panelOpacity(page)).toEqual([1, 1, 1, 1]);
});

test('an arrow key during a drag down puts the viewer back and changes the photo', async ({ page }) => {
    await open(page, 'harbour-dusk');
    await pullDown(page, H / 2);
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/\/photos\/ridge-pano$/);

    expect(await viewerY(page)).toBe(0);

    await expect(gridTile(page, 'harbour-dusk')).toBeHidden();
    await page.mouse.up();
    await expect(page).toHaveURL(/\/photos\/ridge-pano$/);
});

test('the grid behind a dragged photo fits a window resized meanwhile', async ({ page }) => {
    await page.goto('/photos');
    await gridTile(page, 'harbour-dusk').click();
    await expect(page.locator('main[data-view=photo][data-mode]')).toBeVisible();
    await settled(page);
    await page.setViewportSize({ width: 800, height: H });
    await page.mouse.move(400, H * 0.3);
    await page.mouse.down();
    await page.mouse.move(400, H * 0.8, { steps: 5 });

    // The widest row reaches the new right edge and none passes it.
    await expect
        .poll(() =>
            page
                .locator('main[data-view=grid] a')
                .evaluateAll((tiles: HTMLElement[]) =>
                    Math.round(Math.max(...tiles.map((a) => a.offsetLeft + a.offsetWidth))),
                ),
        )
        .toBe(800);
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

    await page.locator('[data-panel=site] a').first().focus(); // the only links a fitted photo has

    await page.keyboard.press('f');

    expect(await mode(page)).toBe('fit');
});

test('Z toggles fit and back, but Ctrl+Z does not', async ({ page }) => {
    await open(page, 'harbour-dusk');

    for (const [key, expected] of [
        ['z', 'fit'],
        ['Control+z', 'fit'],
        ['Shift+Z', 'fill'],
    ] as const) {
        await page.keyboard.press(key);

        expect(await mode(page)).toBe(expected);

        await settled(page);
    }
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
                .querySelector('main[data-view=photo]')
                ?.addEventListener('viewer:show-panels', () => document.body.setAttribute('data-shown', ''));
        });

        await swipe(page, [W / 2, H * 0.8], [W / 2, H * 0.3]);
        await expect(page.locator('body[data-shown]')).toBeAttached();
        await expect(page).toHaveURL(/\/photos\/harbour-dusk$/);
    });

    test('touch swipe up brings hidden panels back and the viewer springs back', async ({ page }) => {
        await open(page, 'harbour-dusk');
        await page.keyboard.press('i');
        await expect(page.locator('main[data-view=photo]')).toHaveAttribute('data-panels', 'hidden');
        await swipe(page, [W / 2, H * 0.8], [W / 2, H * 0.3]);
        await expect(page.locator('main[data-view=photo]')).not.toHaveAttribute('data-panels', 'hidden');
        await settled(page);

        expect(await viewerY(page)).toBe(0);
    });

    // Skipped while the blurb panel is hidden (`PANEL_CLASS.blurb`).
    test.skip('a finger scrolls a long blurb and leaves the photo alone', async ({ page }) => {
        await open(page, 'harbour-dusk');

        const blurb = page.locator('[data-panel=blurb]');

        await blurb.evaluate((el) => (el.innerHTML = '<p>Line</p>'.repeat(40)));

        const b = await blurb.boundingBox();

        if (!b) {
            throw new Error('no blurb');
        }

        await swipe(page, [b.x + 30, b.y + b.height - 10], [b.x + 30, b.y + 10]);

        await expect.poll(() => blurb.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
        await settled(page);

        expect(await viewerY(page)).toBe(0);
        expect(await mode(page)).toBe('fill');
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

const blockX = (page: Page) =>
    page
        .locator('main[data-view=photo] > :is([data-panel=title], [data-bottom])')
        .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().left));

const headerX = (page: Page) =>
    page.locator('[data-panel=site]').evaluate((el) => Math.round(el.getBoundingClientRect().left));

test('the header goes along with a drag only past the first or last photo, and springs back', async ({ page }) => {
    for (const [slug, sign] of [
        ['harbour-dusk', 1],
        ['plain-room', -1],
    ] as const) {
        await open(page, slug);
        await page.mouse.move(W / 2, H / 2);
        await page.mouse.down();
        await page.mouse.move(W / 2 + 300 * sign, H / 2, { steps: 5 });

        expect(await headerX(page)).toBe(await slotX(page));
        expect((await headerX(page)) * sign).toBeGreaterThan(0);

        await page.mouse.move(W / 2 - 300 * sign, H / 2, { steps: 5 }); // the same drag, now towards a photo

        expect(await headerX(page)).toBe(0);

        await page.mouse.move(W / 2 + 300 * sign, H / 2, { steps: 5 });

        // Right after the release the header is on its way back, not home at once.
        await page.evaluate(() => {
            addEventListener(
                'pointerup',
                () => {
                    const left = document.querySelector('[data-panel=site]')?.getBoundingClientRect().left;

                    document.body.dataset['released'] = String(left);
                },
                { once: true },
            );
        });
        await page.mouse.up();

        expect(Number(await page.locator('body').getAttribute('data-released')) * sign).toBeGreaterThan(0);

        await settled(page);

        expect(await headerX(page)).toBe(0);
    }
});

test('an arrow key slides the header home from a drag past the first photo, or from a nudge', async ({ page }) => {
    await open(page, 'harbour-dusk');

    /** Presses the arrow to the next photo: where the header was, and where it is as the slide starts and half way. */
    const pressRight = (nudge: boolean) =>
        page.evaluate((n) => {
            const left = () => document.querySelector('[data-panel=site]')?.getBoundingClientRect().left ?? NaN;

            const press = (key: string) => dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true }));

            const at = (ms: number) => {
                for (const a of document.getAnimations()) {
                    a.pause();
                    a.currentTime = ms;
                }

                return left();
            };

            if (n) {
                press('ArrowLeft');
                at(150); // the furthest out
            }

            const before = left();

            press('ArrowRight');

            const [start, later] = [at(0), at(150)];

            for (const a of document.getAnimations()) {
                a.play();
            }

            return { before, start, later };
        }, nudge);

    await page.mouse.move(W / 2, H / 2);
    await page.mouse.down();
    await page.mouse.move(W / 2 + 300, H / 2, { steps: 5 });

    const fromDrag = await pressRight(false);

    await page.mouse.up();
    await settled(page);

    expect(await headerX(page)).toBe(0);

    await open(page, 'harbour-dusk');

    const fromNudge = await pressRight(true);

    await settled(page);

    expect(await headerX(page)).toBe(0);
    expect(fromDrag.before).toBeGreaterThan(50);
    expect(fromNudge.before).toBeCloseTo(24, 0);

    for (const { before, start, later } of [fromDrag, fromNudge]) {
        expect(start).toBeCloseTo(before, 0);
        expect(later).toBeGreaterThan(0);
        expect(later).toBeLessThan(before);
    }
});

test('the panels go along with a sideways drag, faster than the photo, and spring back', async ({ page }) => {
    await open(page, 'harbour-dusk');
    await page.mouse.move(W / 2, H / 2);
    await page.mouse.down();

    // Past the first photo, then towards the next one.
    for (const dx of [300, -300]) {
        await page.mouse.move(W / 2 + dx, H / 2, { steps: 5 });

        const slot = await slotX(page);
        const photo = (await photoWindows(page))[0]?.inside ?? NaN;

        expect(Math.sign(slot)).toBe(Math.sign(dx));
        expect(photo * Math.sign(dx)).toBeLessThan(0); // behind its window, and so behind the panels

        for (const left of await blockX(page)) {
            expect(Math.round(left)).toBe(slot);
        }
    }

    await page.mouse.move(W / 2 - 20, H / 2); // let go near where it began, or it would be a swipe
    await page.mouse.up();
    await settled(page);

    expect(await blockX(page)).toEqual([0, 0]);
});

test('the old panels go on from where a drag to another photo left them', async ({ page }) => {
    await open(page, 'harbour-dusk');
    await page.mouse.move(W * 0.8, H / 2);
    await page.mouse.down();
    await page.mouse.move(W * 0.4, H / 2, { steps: 4 });

    const dragged = (await blockX(page))[0] ?? NaN;

    expect(dragged).toBeLessThan(-400);

    // The title of the old photo right after the release, and a little later.
    await page.evaluate(() => {
        addEventListener(
            'pointerup',
            () => {
                const x = [0, 100].map((ms) => {
                    for (const a of document.getAnimations()) {
                        a.pause();
                        a.currentTime = ms;
                    }

                    return document.querySelector('.panel-ghost > *')?.getBoundingClientRect().left ?? NaN;
                });

                document.body.dataset['ghost'] = x.join(' ');

                for (const a of document.getAnimations()) {
                    a.play();
                }
            },
            { once: true },
        );
    });
    await page.mouse.up();

    const [start, later] = ((await page.locator('body').getAttribute('data-ghost')) ?? '').split(' ').map(Number);

    expect(start).toBeCloseTo(dragged, 0);
    expect(later).toBeLessThan(dragged - 100);

    await settled(page);

    expect(await blockX(page)).toEqual([0, 0]);
    await expect(page).toHaveURL(/\/photos\/ridge-pano$/);
});

test('a shaky click on the edge drifts the old panels like a steady one', async ({ page }) => {
    await open(page, 'harbour-dusk');
    await page.evaluate(() => {
        addEventListener(
            'pointerup',
            () => {
                for (const a of document.getAnimations()) {
                    a.pause();
                    a.currentTime = 100;
                }

                const old = document.querySelector('.panel-ghost > *');

                document.body.dataset['ghost'] = String(old?.getBoundingClientRect().left);
            },
            { once: true },
        );
    });
    await page.mouse.move(W * 0.95, H / 2);
    await page.mouse.down();
    await page.mouse.move(W * 0.95 - 8, H / 2); // less than 10 px is still a click
    await page.mouse.up();
    await expect(page).toHaveURL(/\/photos\/ridge-pano$/);

    expect(Math.abs(Number(await page.locator('body').getAttribute('data-ghost')))).toBeLessThan(TAP_MAX_PX);
});

for (const [name, slug, sign, act] of [
    ['ArrowLeft on the first photo', 'harbour-dusk', 1, (page: Page) => page.keyboard.press('ArrowLeft')],
    ['ArrowRight on the last photo', 'plain-room', -1, (page: Page) => page.keyboard.press('ArrowRight')],
    ['a click on the left edge of the first photo', 'harbour-dusk', 1, (page: Page) => page.mouse.click(20, H / 2)],
] as const) {
    test(`${name} nudges the photo and the panels together`, async ({ page }) => {
        await open(page, slug);

        // Stops every slide half way, where the nudge is the furthest out.
        await page.evaluate(() => {
            const { animate } = Element.prototype;

            Element.prototype.animate = function (...args) {
                const a = animate.apply(this, args);

                a.pause();
                a.currentTime = 150;

                return a;
            };
        });
        await act(page);

        expect(await slotX(page)).toBe(24 * sign);

        for (const left of await blockX(page)) {
            expect(left).toBeCloseTo(24 * sign, 1);
        }

        expect(await headerX(page)).toBe(24 * sign);

        await page.evaluate(() => {
            for (const a of document.getAnimations()) {
                a.play();
            }
        });
        await settled(page);

        expect(await slotX(page)).toBe(0);
        expect(new URL(page.url()).pathname).toBe(`/photos/${slug}`);
    });
}

test('the other arrow key during a nudge still slides', async ({ page }) => {
    await open(page, 'harbour-dusk');

    const sliding = await page.evaluate(() => {
        for (const key of ['ArrowLeft', 'ArrowRight']) {
            dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true }));
        }

        return document.querySelector('.panel-ghost') !== null;
    });

    expect(sliding).toBe(true);

    await settled(page);

    expect(await blockX(page)).toEqual([0, 0]);
});

test('a held arrow key or reduced motion does not nudge', async ({ page }) => {
    await open(page, 'harbour-dusk');

    const running = (repeat: boolean) =>
        page.evaluate((r) => {
            dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', cancelable: true, repeat: r }));

            return document.getAnimations().length;
        }, repeat);

    expect(await running(true)).toBe(0);

    await page.emulateMedia({ reducedMotion: 'reduce' });

    expect(await running(false)).toBe(0);
});

test('ArrowDown nudges the whole viewer up and back; a held key or reduced motion does not', async ({ page }) => {
    await open(page, 'ridge-pano');

    /** Where the viewer is half way through what the key started, the furthest out; null if nothing moves. */
    const press = (repeat: boolean) =>
        page.evaluate((r) => {
            dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true, repeat: r }));

            const [a] = document.getAnimations();

            if (!a) {
                return null;
            }

            a.pause();
            a.currentTime = 150;

            const top = document.querySelector('main[data-view=photo]')?.getBoundingClientRect().top;

            a.play();

            return top;
        }, repeat);

    expect(await press(true)).toBeNull();
    expect(await press(false)).toBe(-24);

    await settled(page);

    expect((await box(page)).y).toBe(0);
    expect(new URL(page.url()).pathname).toBe('/photos/ridge-pano');

    await page.emulateMedia({ reducedMotion: 'reduce' });

    expect(await press(false)).toBeNull();
});

/** The loaded photos' windows from left to right, and how far each photo sits from the left edge of its window. */
const photoWindows = (page: Page) =>
    page.locator('.viewer-slot:has(img)').evaluateAll((els) =>
        els
            .map((el) => {
                const { left, right } = el.getBoundingClientRect();
                const inside = (el.querySelector('.viewer-frame')?.getBoundingClientRect().left ?? NaN) - left;
                return { left, right, inside };
            })
            .sort((a, b) => a.left - b.left),
    );

/** Drags the first photo to the left and checks the bar and how far both photos lag. Returns the check, to repeat it. */
async function expectBar(page: Page, parallax: number) {
    await expect(page.locator('.viewer-slot:has(img)')).toHaveCount(2);

    const rest = await photoWindows(page);

    expect(rest[0]).toMatchObject({ left: 0, right: W }); // the bar is off the screen

    const check = async () => {
        const moved = await photoWindows(page);

        expect(moved[0]?.right).toBeGreaterThan(0);
        expect(moved[0]?.right).toBeLessThan(W);
        expect((moved[1]?.left ?? NaN) - (moved[0]?.right ?? NaN)).toBeCloseTo(16, 1);

        for (const [i, r] of rest.entries()) {
            const w = moved[i];

            expect((w?.inside ?? NaN) - r.inside).toBeCloseTo(-parallax * (w?.left ?? NaN), 1);
        }
    };

    await page.mouse.move(W * 0.8, H / 2);
    await page.mouse.down();
    await page.mouse.move(W * 0.4, H / 2, { steps: 4 });
    await check();

    return check;
}

test('a black bar passes in front of the photos as they are dragged and slide', async ({ page }) => {
    await open(page, 'harbour-dusk');

    const check = await expectBar(page, 0.15);

    const dragged = await photoWindows(page);
    const pauseAt = (ms: number) =>
        page.evaluate((t) => {
            for (const a of document.getAnimations()) {
                a.pause();
                a.currentTime = t;
            }
        }, ms);

    // Let go as a swipe: the slide to the next photo goes on from where the drag left both photos.
    await page.mouse.up();
    await pauseAt(0);

    const [first, second] = await photoWindows(page);

    expect(first?.left).toBeCloseTo(dragged[0]?.left ?? NaN, 1);
    expect(second?.left).toBeCloseTo(dragged[1]?.left ?? NaN, 1);

    await check();
    await pauseAt(100);
    await check();
    await page.evaluate(() => {
        for (const a of document.getAnimations()) {
            a.play();
        }
    });
    await settled(page);
    await expect(page).toHaveURL(/\/photos\/ridge-pano$/);

    expect(await slotX(page)).toBe(0);
    expect(await frame(page).evaluate((el) => getComputedStyle(el).translate)).toBe('none');
});

test('reduced motion keeps the bar between dragged photos but not the parallax', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, 'harbour-dusk');
    await expectBar(page, 0);
});
