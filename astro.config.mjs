import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';

// SITE_OUT_DIR: lets the e2e suite build a second fixture site next to dist/.
export default defineConfig({
    site: 'https://vancura.photos',
    trailingSlash: 'never',
    integrations: [sitemap()],
    vite: { plugins: [tailwindcss()] },
    outDir: process.env['SITE_OUT_DIR'] ?? 'dist',
});
