import { readFile } from 'node:fs/promises';
import { expect, type Page, test } from '@playwright/test';

declare global {
    interface Window {
        finishDownload: () => void;
    }
}

const RING = '.viewer-slot:not([inert]) .viewer-progress';
const SHOWN = '.viewer-slot:not([inert]) img:not(.pending)';

test.beforeEach(async ({ page }) => {
    await page.route('https://img.vancura.photos/**', async (route) => {
        const slug = /img\.vancura\.photos\/(.+)-(?:\d+|og)-[0-9a-f]{8}\.jpg$/.exec(route.request().url())?.[1];

        if (!slug) {
            return route.abort();
        }

        const file = slug.startsWith('many-') ? 'harbour-dusk' : slug; // the photos of the second site have no files

        return route.fulfill({ contentType: 'image/jpeg', body: await readFile(`tests/fixtures/e2e/img/${file}.jpg`) });
    });
});

/** Opens a photo page. The download of `slow` stops at a quarter until `finishDownload` is called in the page. */
async function openWithSlowPhoto(page: Page, url: string, slow: string) {
    await page.addInitScript((slow) => {
        const { fetch } = window;

        const finished = new Promise<void>((r) => {
            window.finishDownload = r;
        });

        window.fetch = async (input, init) => {
            const res = await fetch(input, init);

            if (!String(input).includes(slow)) {
                return res;
            }

            const file = new Uint8Array(await res.arrayBuffer());
            const quarter = Math.round(file.length / 4);

            const body = new ReadableStream({
                async start(controller) {
                    // As with a real download, cancelling the request breaks off the file.
                    init?.signal?.addEventListener('abort', () => controller.error(init.signal?.reason));

                    controller.enqueue(file.slice(0, quarter));

                    await finished;

                    controller.enqueue(file.slice(quarter));
                    controller.close();
                },
            });

            return new Response(body, {
                headers: { 'content-type': 'image/jpeg', 'content-length': String(file.length) },
            });
        };
    }, slow);

    await page.goto(url);
    await expect(page.locator('[aria-live=polite]')).toBeAttached();
}

test('a slow photo shows how far its download is, in the middle of the screen, until it is there', async ({ page }) => {
    await openWithSlowPhoto(page, '/photos/harbour-dusk', 'ridge-pano');
    await page.keyboard.press('ArrowRight');

    const ring = page.locator(RING);

    await expect(ring).toBeVisible();
    await expect(ring).toHaveAttribute('aria-valuenow', '25');
    await expect(ring).toHaveCSS('filter', /drop-shadow/);

    // Polled: the photo may still be sliding in.
    await expect
        .poll(() =>
            ring.evaluate((el) => {
                const r = el.getBoundingClientRect();

                return [r.x + r.width / 2 - innerWidth / 2, r.y + r.height / 2 - innerHeight / 2].map(Math.round);
            }),
        )
        .toEqual([0, 0]);

    await page.evaluate(() => window.finishDownload());
    await expect(page.locator(SHOWN)).toBeVisible();
    await expect(ring).toHaveCount(0);
});

// On the site with 24 photos: moving on far enough gives the slot of the slow photo to another one.
test('a photo left while it downloads does not leave its ring to the next one in its slot', async ({ page }) => {
    await openWithSlowPhoto(page, 'http://localhost:4398/photos/many-12', 'many-11');
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/\/many-11$/);
    await expect(page.locator(RING)).toBeVisible();

    for (const slug of ['many-10', 'many-09', 'many-08']) {
        await page.keyboard.press('ArrowRight');
        await expect(page).toHaveURL(new RegExp(`/${slug}$`));
    }

    await expect(page.locator(SHOWN)).toBeVisible();
    await expect(page.locator('.viewer-progress')).toHaveCount(0);
});

// Chrome may never settle `decode()` of an image that loses its file meanwhile. Here both neighbours do that.
test('a photo left while it decodes does not leave its ring to the next one in its slot', async ({ page }) => {
    await page.addInitScript(() => {
        const { decode } = HTMLImageElement.prototype;
        let stuck = 0;

        HTMLImageElement.prototype.decode = function () {
            // The entry image, which the viewer waits for, is not a downloaded blob.
            if (this.src.startsWith('blob:') && stuck < 2) {
                stuck += 1;

                return new Promise(() => {});
            }

            return decode.call(this);
        };
    });

    await page.goto('http://localhost:4398/photos/many-12');
    await expect(page.locator('.viewer-progress')).toHaveCount(2);

    for (const slug of ['many-11', 'many-10', 'many-09']) {
        await page.keyboard.press('ArrowRight');
        await expect(page).toHaveURL(new RegExp(`/${slug}$`));
    }

    await expect(page.locator(SHOWN)).toBeVisible();
    await expect(page.locator('.viewer-progress')).toHaveCount(0);
});

test('a photo left while it downloads starts again behind the one on screen', async ({ page }) => {
    await page.addInitScript(() => {
        const { fetch } = window;

        window.fetch = (input, init) => {
            const slug = /many-\d\d/.exec(String(input))?.[0];

            if (slug) {
                performance.mark(`${slug} ${init?.priority}`);
                init?.signal?.addEventListener('abort', () => performance.mark(`${slug} cancelled`));
            }

            return fetch(input, init);
        };
    });

    const log = (slug: string) =>
        page.evaluate(
            (slug) =>
                performance
                    .getEntriesByType('mark')
                    .map((m) => m.name)
                    .filter((n) => n.startsWith(slug)),
            slug,
        );

    // From the grid, as the first photo of a page is not downloaded this way.
    await openWithSlowPhoto(page, 'http://localhost:4398/photos/many-20', 'many-11');
    await page.keyboard.press('Escape');
    await page.locator('main.grid a[data-slug=many-11]').click();
    await expect(page.locator(RING)).toBeVisible();

    expect(await log('many-11')).toEqual(['many-11 high']);

    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/\/many-10$/);

    expect(await log('many-11')).toEqual(['many-11 high', 'many-11 cancelled', 'many-11 low']);
    expect(await log('many-10')).toEqual(['many-10 low']); // already on its way: not started again

    // Going back finds it whole.
    await page.evaluate(() => window.finishDownload());
    await page.keyboard.press('ArrowLeft');
    await expect(page).toHaveURL(/\/many-11$/);
    await expect(page.locator(SHOWN)).toBeVisible();
});

test('the ring shows only once a download takes a while', async ({ page }) => {
    await page.addInitScript(() => {
        const { fetch } = window;

        window.fetch = (input, init) => {
            if (String(input).includes('ridge-pano')) {
                performance.mark('download');
            }

            return fetch(input, init);
        };

        new MutationObserver(() => {
            if (document.querySelector('.viewer-progress')) {
                performance.mark('ring');
            }
        }).observe(document, { childList: true, subtree: true });
    });

    await openWithSlowPhoto(page, '/photos/harbour-dusk', 'ridge-pano');
    await expect(page.locator('.viewer-progress')).toBeAttached();

    const delay = await page.evaluate(() => {
        const [download] = performance.getEntriesByName('download');
        const [ring] = performance.getEntriesByName('ring');

        return download && ring ? ring.startTime - download.startTime : 0;
    });

    expect(delay).toBeGreaterThan(450); // the timer's 500 ms, less rounding
});

test('a photo still loads, without a ring, when the image host does not allow reading its files', async ({ page }) => {
    await page.route('https://img.vancura.photos/ridge-pano-*', (route) =>
        route.request().resourceType() === 'fetch' ? route.abort() : route.fallback(),
    );

    await page.goto('/photos/harbour-dusk');
    await expect(page.locator('[aria-live=polite]')).toBeAttached();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator(SHOWN)).toBeVisible();
    await expect(page.locator('.viewer-progress')).toHaveCount(0);
});
