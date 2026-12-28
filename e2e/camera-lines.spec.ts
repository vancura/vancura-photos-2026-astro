import { readFile } from 'node:fs/promises';
import { expect, type Page, test } from '@playwright/test';

const W = 1280;
const H = 720;

// Harbour at dusk, then Ridge panorama with the same date, camera and lens, then Plain room with nothing in common.
const CAMERA: Record<string, string[]> = {
    'ridge-pano': ['GFX100 II', 'GF 45mm ƒ/4', '45mm   1/60s   ƒ/8   ISO 400'],
    'plain-room': ['X100V', '23mm   1/30s   ƒ/2   ISO 800'],
};
const DATE: Record<string, string> = { 'ridge-pano': '2024-05-10' };

test.beforeEach(async ({ page }) => {
    await page.route('https://img.vancura.photos/**', async (route) => {
        const slug = /img\.vancura\.photos\/(.+)-(?:\d+|og)-[0-9a-f]{8}\.jpg$/.exec(route.request().url())?.[1];

        if (!slug) {
            return route.abort();
        }

        return route.fulfill({ contentType: 'image/jpeg', body: await readFile(`tests/fixtures/e2e/img/${slug}.jpg`) });
    });

    await page.route('**/photos.json', async (route) => {
        const response = await route.fetch();
        const photos: { slug: string; date: string; camera: string[] }[] = await response.json();

        return route.fulfill({
            response,
            json: photos.map((p) => ({ ...p, date: DATE[p.slug] ?? p.date, camera: CAMERA[p.slug] ?? p.camera })),
        });
    });

    await page.goto('/photos/harbour-dusk');
    await expect(page.locator('[aria-live=polite]')).toBeAttached();
});

const settled = (page: Page) => page.waitForFunction(() => document.getAnimations().length === 0);

/** How far each camera line, the date and the title are from their place at rest. */
const shifts = (page: Page) =>
    page.evaluate(() => {
        const right = (el: Element) => el.getBoundingClientRect().right;
        const left = (selector: string) =>
            Math.round((document.querySelector(selector)?.getBoundingClientRect().left ?? NaN) - 16);

        return {
            lines: [...document.querySelectorAll('[data-panel=camera] > *')].map((el) =>
                Math.round(right(el) - (innerWidth - 16)),
            ),
            date: left('[data-panel=title] time'),
            title: left('[data-panel=title] h1'),
        };
    });

/** Presses a key and stops everything `ms` later: what the new and the old camera lines look like then. */
const afterKey = (page: Page, press: string, ms: number) =>
    page.evaluate(
        ([key, time]) => {
            dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true }));

            for (const a of document.getAnimations()) {
                a.pause();
                a.currentTime = time;
            }

            /** Its own opacity times that of everything it is in; 0 if it is invisible. */
            const opacity = (el: Element): number => {
                let o = getComputedStyle(el).visibility === 'visible' ? 1 : 0;

                for (let e: Element | null = el; e; e = e.parentElement) {
                    o *= Number(getComputedStyle(e).opacity);
                }

                return o;
            };

            const look = (el: Element) => ({ text: el.textContent, opacity: opacity(el) });
            const isLine = (el: Element) => !el.children.length && /GF|X100V|ISO/.test(el.textContent);

            return {
                now: [...document.querySelectorAll('[data-panel=camera] > *')].map(look),
                old: [...document.querySelectorAll('.panel-ghost *')].filter(isLine).map(look),
                date: [...document.querySelectorAll('[data-panel=title] time')].map(look)[0]?.opacity,
                oldDate: [...document.querySelectorAll('.panel-ghost time')].map(look)[0]?.opacity,
            };
        },
        [press, ms] as const,
    );

test('an arrow key changes only the camera line that differs, and not the same date', async ({ page }) => {
    const { now, old, date, oldDate } = await afterKey(page, 'ArrowRight', 150);

    // Nothing of the new line yet; the same lines are there, once.
    expect(now.map((l) => l.opacity)).toEqual([1, 1, 0]);
    expect(old.slice(0, 2).map((l) => l.opacity)).toEqual([0, 0]);
    expect(old[2]?.opacity).toBeGreaterThan(0);
    expect([date, oldDate]).toEqual([1, 0]);
    expect(await shifts(page)).toEqual({ lines: [0, 0, 24], date: 0, title: 24 });
});

test('camera lines that have nothing in common all change, and so does another date', async ({ page }) => {
    await page.keyboard.press('ArrowRight');
    await settled(page);

    const { now, old, date, oldDate } = await afterKey(page, 'ArrowRight', 100);

    expect(now.map((l) => l.opacity)).toEqual([0, 0]);
    expect(date).toBe(0);
    expect(oldDate).toBeGreaterThan(0);

    for (const line of old) {
        expect(line.opacity).toBeGreaterThan(0);
    }
});

test('changing the photo again does not flash a camera line that was not there yet', async ({ page }) => {
    await afterKey(page, 'ArrowRight', 100);

    // A press ends the slide, so the next key does not jump; the panels are still changing.
    await page.mouse.move(W / 2, H / 2);
    await page.mouse.down();

    const { old } = await afterKey(page, 'ArrowRight', 0);

    expect(old.filter((l) => l.text === CAMERA['ridge-pano']?.[2]).map((l) => l.opacity)).toEqual([0]);
});

test('a swipe moves only the title and the camera line that differs, and so does letting go of it', async ({
    page,
}) => {
    await page.mouse.move(W * 0.8, H / 2);
    await page.mouse.down();
    await page.mouse.move(W * 0.4, H / 2, { steps: 4 });

    const { lines, date, title } = await shifts(page);

    expect(title).toBeLessThan(-400);
    expect(lines).toEqual([0, 0, title]);
    expect(date).toBe(0);

    // Back past the start in the same drag: no photo that way, so all of them go along.
    await page.mouse.move(W * 0.95, H / 2, { steps: 4 });

    const past = await shifts(page);

    expect(past.title).toBeGreaterThan(0);
    expect(past).toEqual({ lines: [past.title, past.title, past.title], date: past.title, title: past.title });

    await page.mouse.move(W * 0.4, H / 2, { steps: 4 });

    expect(await shifts(page)).toEqual({ lines: [0, 0, title], date: 0, title });

    // Right after the release, where are the old line that differs and the ones that stay?
    await page.evaluate(() => {
        addEventListener(
            'pointerup',
            () => {
                const lefts = [...document.querySelectorAll('.panel-ghost *, [data-panel=camera] > *')]
                    .filter((el) => !el.children.length && /GF|ISO/.test(el.textContent))
                    .filter((el) => getComputedStyle(el).visibility === 'visible')
                    .map((el) => Math.round(el.getBoundingClientRect().right - (innerWidth - 16)));

                document.body.dataset['released'] = JSON.stringify(lefts);
            },
            { once: true },
        );
    });
    await page.mouse.up();

    // The new lines (the same two, and the one coming in), then the old one, still under the pointer.
    expect(JSON.parse((await page.locator('body').getAttribute('data-released')) ?? '')).toEqual([0, 0, 24, title]);

    await settled(page);

    expect(await shifts(page)).toEqual({ lines: [0, 0, 0], date: 0, title: 0 });
    await expect(page).toHaveURL(/\/photos\/ridge-pano$/);
});

test('a drag that springs back leaves the same date and camera lines in place', async ({ page }) => {
    await page.evaluate(() => {
        addEventListener('pointercancel', () => {
            for (const a of document.getAnimations()) {
                a.pause();
            }
        });
    });
    await page.mouse.move(W * 0.8, H / 2);
    await page.mouse.down();
    await page.mouse.move(W * 0.6, H / 2, { steps: 4 });
    await page.evaluate(() => {
        const root = document.querySelector('main[data-view=photo]');

        root?.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1, pointerType: 'mouse', bubbles: true }));
    });

    const { lines, date, title } = await shifts(page);

    expect(title).toBeLessThan(-200);
    expect(lines).toEqual([0, 0, title]);
    expect(date).toBe(0);
});

// Skipped while the blurb panel is hidden (`PANEL_CLASS.blurb`).
test.skip('on a phone, the same camera lines fade when the blurb under them goes away', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 700 });

    const { now, old, date } = await afterKey(page, 'ArrowRight', 100);

    expect(date).toBe(1);
    expect(now.map((l) => l.opacity)).toEqual([0, 0, 0]);
    expect(old).toHaveLength(3);

    for (const line of old) {
        expect(line.opacity).toBeGreaterThan(0);
    }
});
