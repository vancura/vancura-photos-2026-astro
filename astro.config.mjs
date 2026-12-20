import sitemap from '@astrojs/sitemap';
import { defineConfig } from 'astro/config';

// SITE_OUT_DIR: lets the e2e suite build a second fixture site next to dist/.
export default defineConfig({
  site: 'https://vancura.photos',
  trailingSlash: 'never',
  integrations: [sitemap()],
  outDir: process.env['SITE_OUT_DIR'] ?? 'dist',
});
