import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  use: { baseURL: 'http://localhost:4399' },
  webServer: {
    command: 'pnpm run build && pnpm exec astro preview --port 4399 --ignore-lock',
    url: 'http://localhost:4399',
    env: { SITE_CONTENT_DIR: 'tests/fixtures/e2e' },
    reuseExistingServer: false,
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
