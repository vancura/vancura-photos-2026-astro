import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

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

test('home shows the newest photo with preload and canonical', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('img', { name: 'Boats moored in a harbour at dusk' })).toBeVisible();
    await expect(page.locator('link[rel=preload][as=image]')).toHaveAttribute('imagesrcset', /harbour-dusk-480/);
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', 'https://vancura.photos/');
    await expect(page.locator('link[rel=alternate][type="application/rss+xml"]')).toHaveAttribute('href', '/rss.xml');
    await expect(page).toHaveTitle('Václav Vančura Photography – Harbour at dusk');
});

test('text uses InnovatorGrotesk, and each preloaded font matches a font-face URL', async ({ page }) => {
    await page.goto('/photos');
    await expect(page.locator('body')).toHaveCSS('font-family', /^"?InnovatorGrotesk"?,/);

    const preloads = await page
        .locator('link[rel=preload][as=font]')
        .evaluateAll((links) => links.map((link) => link.getAttribute('href')));
    const faces = await page.evaluate(() =>
        [...document.styleSheets]
            .flatMap((sheet) => [...sheet.cssRules])
            .filter((rule) => rule instanceof CSSFontFaceRule)
            .map((rule) => rule.cssText),
    );

    expect(preloads).toHaveLength(2);

    for (const href of preloads) {
        expect(faces.filter((face) => face.includes(`"${href}"`))).toHaveLength(1);
    }
});

test('direct photo URL renders title, date, camera line', async ({ page }) => {
    await page.goto('/photos/harbour-dusk');
    await expect(page.getByRole('heading', { name: 'Harbour at dusk' })).toBeVisible();
    await expect(page.getByText('May 10, 2024')).toBeVisible();
    await expect(page.getByText('45mm   1/250s   ƒ/5.6   ISO 100   -0.7 EV')).toBeVisible();
    await expect(page.locator('em', { hasText: 'east pier' })).toBeHidden(); // the blurb is not shown for now
    await expect(page.locator('main script')).toHaveCount(0);
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute(
        'href',
        'https://vancura.photos/photos/harbour-dusk',
    );
});

// The page's own markup is the first photo; the viewer fills in the other two.
test('the line under the title shows the location, the date or both', async ({ page }) => {
    await page.route('**/photos.json', async (route) => {
        const response = await route.fetch();
        const [first, { date: _, ...undated }, last] = await response.json();

        return route.fulfill({
            response,
            json: [first, { ...undated, location: 'Berlin' }, { ...last, location: 'Berlin' }],
        });
    });

    await page.goto('/photos/harbour-dusk');
    await expect(page.locator('[aria-live=polite]')).toBeAttached();

    const line = page.locator('main > [data-panel=title] > :not(h1)');

    await expect(line).toHaveText('May 10, 2024');
    await expect(line).toHaveAttribute('datetime', '2024-05-10');

    await page.keyboard.press('ArrowRight');
    await expect(line).toHaveText('Berlin');
    await expect(page.locator('main > [data-panel=title] time')).toHaveCount(0);

    await page.keyboard.press('ArrowRight');
    await expect(line).toHaveText('Berlin, December 1, 2023');
    await expect(line).toHaveAttribute('datetime', '2023-12-01');
});

test('photo without blurb or camera data has no empty panels', async ({ page }) => {
    await page.goto('/photos/plain-room');
    await expect(page.getByRole('heading', { name: 'Plain room' })).toBeVisible();
    await expect(page.locator('[data-panel=blurb], [data-panel=camera]')).toHaveCount(0);
});

test('panorama keeps its ratio data and grid links to every photo', async ({ page }) => {
    await page.goto('/photos');
    await expect(page.locator('a[href^="/photos/"]')).toHaveCount(3);
    await expect(page.getByRole('link', { name: 'vancura.dev' })).toHaveAttribute('href', 'https://vancura.dev');

    const json = await (await page.request.get('/photos.json')).json();

    expect(json.map((p: { slug: string }) => p.slug)).toEqual(['harbour-dusk', 'ridge-pano', 'plain-room']);
    expect(json[1].width / json[1].height).toBe(10);
});

test('unknown photo URL serves the 404 page', async ({ page }) => {
    const res = await page.goto('/photos/nope');

    expect(res?.status()).toBe(404);

    await expect(page.getByRole('link', { name: /photos/i })).toHaveAttribute('href', '/photos');
});

test('rss and sitemap exist and list every photo', async ({ request }) => {
    const rss = await (await request.get('/rss.xml')).text();

    expect(rss).toContain('<title>Václav Vančura Photography</title>');
    expect(rss.match(/<item>/g)).toHaveLength(3);
    expect(rss).toContain('https://vancura.photos/photos/harbour-dusk');
    expect(rss.indexOf('harbour-dusk')).toBeLessThan(rss.indexOf('plain-room'));
    expect((await request.get('/sitemap-index.xml')).ok()).toBe(true);

    const sitemap = await (await request.get('/sitemap-0.xml')).text();

    for (const path of ['/photos/harbour-dusk', '/photos/ridge-pano', '/photos/plain-room', '/photos']) {
        expect(sitemap).toContain(`https://vancura.photos${path}<`);
    }
});

test('entry photo sizes cover the viewport, and the home preload matches', async ({ page }) => {
    await page.goto('/');

    // harbour-dusk is 3000x2000: cover width is max(100vw, 150vh).
    await expect(page.getByRole('img', { name: 'Boats moored in a harbour at dusk' })).toHaveAttribute(
        'sizes',
        'max(100vw, 150.00vh)',
    );

    await expect(page.locator('link[rel=preload][as=image]')).toHaveAttribute('imagesizes', 'max(100vw, 150.00vh)');
});

test('rss item links and guids have no trailing slash', async ({ request }) => {
    const rss = await (await request.get('/rss.xml')).text();

    for (const slug of ['harbour-dusk', 'ridge-pano', 'plain-room']) {
        expect(rss).toContain(`<link>https://vancura.photos/photos/${slug}</link>`);
        expect(rss).toContain(`>https://vancura.photos/photos/${slug}</guid>`);
    }

    expect(rss).not.toMatch(/<(link|guid[^>]*)>https:\/\/vancura\.photos\/photos\/[^<]*\/</);
});

test('every page has its own title and description', async ({ page }) => {
    const seen = new Map<string, string>();

    for (const path of ['/', '/photos', '/photos/harbour-dusk', '/photos/ridge-pano', '/photos/plain-room']) {
        await page.goto(path);

        const title = await page.title();
        const description = (await page.locator('meta[name=description]').getAttribute('content')) ?? '';

        for (const value of [`title: ${title}`, `description: ${description}`]) {
            expect(seen.get(value), `${path} repeats ${value} of ${seen.get(value)}`).toBeUndefined();
            seen.set(value, path);
        }
    }
});

test('a page with a share image describes it and gives its size', async ({ page }) => {
    const og = (name: string) => page.locator(`meta[property="og:${name}"]`);

    for (const path of ['/', '/photos/harbour-dusk']) {
        await page.goto(path);

        await expect(og('image')).toHaveAttribute('content', /-og-/);
        await expect(og('image:width')).toHaveAttribute('content', '1200');
        await expect(og('image:height')).toHaveAttribute('content', '630');
        await expect(og('image:alt')).toHaveAttribute('content', 'Boats moored in a harbour at dusk');
    }

    await page.goto('/photos');
    await expect(page.locator('meta[property^="og:image"]')).toHaveCount(0);
});

test('the plain cursor is a drawn arrow on every kind of page', async ({ page }) => {
    for (const path of ['/', '/photos', '/photos/harbour-dusk']) {
        await page.goto(path);

        const arrow = await page.locator('body').evaluate((el) => getComputedStyle(el).cursor);

        expect(arrow.match(/url\("data:image\/png/g)).toHaveLength(2); // 1x and 2x, in the CSS so nothing is fetched
        expect(arrow).toMatch(/ 8 5, auto$/); // clicks with the tip
    }
});

test('every link shows the drawn hand', async ({ page }) => {
    for (const path of ['/', '/photos', '/photos/harbour-dusk', '/no-such-page']) {
        await page.goto(path);

        const hands = await page.locator('a').evaluateAll((links) => links.map((a) => getComputedStyle(a).cursor));

        expect(hands.length).toBeGreaterThan(0);

        for (const hand of hands) {
            expect(hand.match(/url\("data:image\/png/g)).toHaveLength(2);
            expect(hand).toMatch(/ 11 5, pointer$/); // clicks with the fingertip
        }
    }
});
