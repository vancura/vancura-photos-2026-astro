import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { CONTACT } from '../src/lib/contact';

const email = `${CONTACT.user}@${CONTACT.domain}`;

// Image origin is not reachable in tests: serve the fixture JPEG for the slug in the URL.
test.beforeEach(async ({ page }) => {
  await page.route('https://img.vancura.photos/**', async (route) => {
    const slug = /img\.vancura\.photos\/(.+)-(?:\d+|og)-[0-9a-f]{8}\.jpg$/.exec(route.request().url())?.[1];
    if (!slug) return route.abort();
    return route.fulfill({ contentType: 'image/jpeg', body: await readFile(`tests/fixtures/e2e/img/${slug}.jpg`) });
  });
});

test('home shows the newest photo with preload and canonical', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('img', { name: 'Boats moored in a harbour at dusk' })).toBeVisible();
  await expect(page.locator('link[rel=preload][as=image]')).toHaveAttribute('imagesrcset', /harbour-dusk-480/);
  await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', 'https://vancura.photos/');
  await expect(page.locator('link[rel=alternate][type="application/rss+xml"]')).toHaveAttribute('href', '/rss.xml');
  await expect(page).toHaveTitle('Harbour at dusk - vancura.photos');
});

test('direct photo URL renders title, date, camera line', async ({ page }) => {
  await page.goto('/photos/harbour-dusk');
  await expect(page.getByRole('heading', { name: 'Harbour at dusk' })).toBeVisible();
  await expect(page.getByText('10 May 2024')).toBeVisible();
  await expect(page.getByText('1/250 s   f/5.6   ISO 100   -0.7 EV')).toBeVisible();
  await expect(page.locator('em', { hasText: 'east pier' })).toBeVisible();
  await expect(page.locator('main script')).toHaveCount(0);
  await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', 'https://vancura.photos/photos/harbour-dusk');
});

test('photo without blurb or camera data has no empty panels', async ({ page }) => {
  await page.goto('/photos/plain-room');
  await expect(page.getByRole('heading', { name: 'Plain room' })).toBeVisible();
  await expect(page.locator('[data-panel=blurb], [data-panel=camera]')).toHaveCount(0);
});

test('panorama keeps its ratio data and grid links to every photo', async ({ page }) => {
  await page.goto('/photos');
  await expect(page.locator('a[href^="/photos/"]')).toHaveCount(3);
  await expect(page.getByRole('link', { name: 'Contact' })).toHaveAttribute('href', '/contact');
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
  expect(rss.match(/<item>/g)).toHaveLength(3);
  expect(rss).toContain('https://vancura.photos/photos/harbour-dusk');
  expect(rss.indexOf('harbour-dusk')).toBeLessThan(rss.indexOf('plain-room'));
  expect((await request.get('/sitemap-index.xml')).ok()).toBe(true);
  const sitemap = await (await request.get('/sitemap-0.xml')).text();
  for (const path of ['/photos/harbour-dusk', '/photos/ridge-pano', '/photos/plain-room', '/photos', '/contact']) {
    expect(sitemap).toContain(`https://vancura.photos${path}<`);
  }
});

test('contact mailto is not in the HTML source', async ({ request, page }) => {
  const html = await (await request.get('/contact')).text();
  expect(html).not.toContain(email);
  expect(html).not.toContain('mailto:');
  await page.goto('/contact');
  await expect(page.locator('a[data-mail]')).toHaveAttribute('href', `mailto:${email}`);
});

test('entry photo sizes cover the viewport, and the home preload matches', async ({ page }) => {
  await page.goto('/');
  // harbour-dusk is 3000x2000: cover width is max(100vw, 150vh).
  await expect(page.getByRole('img', { name: 'Boats moored in a harbour at dusk' })).toHaveAttribute('sizes', 'max(100vw, 150.00vh)');
  await expect(page.locator('link[rel=preload][as=image]')).toHaveAttribute('imagesizes', 'max(100vw, 150.00vh)');
});
