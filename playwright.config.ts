import { defineConfig } from '@playwright/test';

export default defineConfig({
    testDir: 'e2e',
    fullyParallel: true,
    use: {
        baseURL: 'http://localhost:4399',
        // The font and analytics hosts fail at once: tests need no network, and a slow font cannot hold back a page's
        // load event.
        launchOptions: {
            args: ['--host-resolver-rules=MAP fonts.vancura.dev ~NOTFOUND, MAP plausible.io ~NOTFOUND'],
        },
    },
    webServer: [
        {
            command: 'pnpm run build && pnpm exec astro preview --port 4399 --ignore-lock',
            url: 'http://localhost:4399',
            env: { SITE_CONTENT_DIR: 'tests/fixtures/e2e', SITE_OUT_DIR: '.out/dist-e2e' },
            reuseExistingServer: false,
            stdout: 'pipe',
            stderr: 'pipe',
        },
        {
            // Second site with 24 mixed-ratio photos for e2e/cls-many.spec.ts; own outDir so it never touches dist/.
            command:
                'node e2e/support/many-fixture.mjs && pnpm run build && pnpm exec astro preview --port 4398 --ignore-lock',
            url: 'http://localhost:4398',
            env: { SITE_CONTENT_DIR: '.out/e2e-many', SITE_OUT_DIR: '.out/dist-many' },
            reuseExistingServer: false,
            stdout: 'pipe',
            stderr: 'pipe',
        },
        {
            // The dev server, for e2e/dev-server.spec.ts, which adds a photo: a copy of the fixtures.
            command:
                'mkdir -p .out && rm -rf .out/e2e-dev && cp -R tests/fixtures/e2e .out/e2e-dev && pnpm exec astro dev --port 4397 --ignore-lock',
            url: 'http://localhost:4397',
            env: { SITE_CONTENT_DIR: '.out/e2e-dev', SITE_OUT_DIR: '.out/dist-dev' },
            reuseExistingServer: false,
            stdout: 'pipe',
            stderr: 'pipe',
        },
    ],
});
