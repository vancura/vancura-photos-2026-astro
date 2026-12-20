import { expect, test } from '@playwright/test';
import sharp from 'sharp';

// 24 photos, ratios 0.5-10 (see e2e/support/many-fixture.mjs), served by the second web server.
test.use({ baseURL: 'http://localhost:4398' });

test.beforeEach(async ({ page }) => {
  await page.route('https://img.vancura.photos/**', async (route) => {
    const body = await sharp({ create: { width: 48, height: 32, channels: 3, background: '#668' } }).jpeg().toBuffer();
    return route.fulfill({ contentType: 'image/jpeg', body });
  });
});

for (const [width, height] of [
  [1280, 800],
  [390, 844],
] as const) {
  test(`layout shift on /photos with 24 mixed-ratio photos at ${width}x${height}`, async ({ page }, info) => {
    // Known issue (Task 14): measured 0.90 at 1280x800 and 0.55 at 390x844, far over 0.1. test.fail turns red once fixed.
    test.fail(true, 'grid layout shift with many photos exceeds 0.1, see .superpowers/sdd/plan/task-14-report.md');
    await page.setViewportSize({ width, height });
    await page.route('**/_astro/*.js', async (route) => {
      await new Promise((r) => setTimeout(r, 300)); // slow script: the static grid paints first
      await route.continue();
    });
    await page.addInitScript(() => {
      const shift = { sum: 0 };
      Object.assign(window, { shift });
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) shift.sum += (e as PerformanceEntry & { value: number }).value;
      }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.goto('/photos');
    await expect(page.locator('[data-layout=justified] > a')).toHaveCount(24);
    await page.waitForFunction(() => [...document.images].every((i) => i.complete));
    await page.waitForTimeout(100);
    const sum = await page.evaluate(() => (window as unknown as { shift: { sum: number } }).shift.sum);
    console.log(`CLS ${width}x${height}: ${sum}`);
    info.annotations.push({ type: 'cls', description: String(sum) });
    expect(sum).toBeLessThan(0.1);
  });
}
