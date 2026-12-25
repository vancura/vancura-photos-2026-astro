import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';

/** Makes `astro dev` behave like the built site in two places. Builds do not use it. */
const devServer = {
    name: 'dev-server',
    enforce: 'post', // Astro puts its middleware first in the stack; ours has to go in front of that

    configureServer(server) {
        // Astro caches getStaticPaths() and cannot know that it reads these files: a new photo's own page was a 404.
        server.watcher.on('all', (_event, file) => {
            if (/[\\/](photo\.yaml|manifest\.json)$/.test(file)) {
                for (const environment of Object.values(server.environments)) {
                    environment.hot.send('astro:content-changed', {});
                }
            }
        });

        return () => {
            // Redirect /photos/ to /photos as Cloudflare does; Astro answers it with a 404 page of its own.
            server.middlewares.stack.unshift({
                route: '',
                handle(req, res, next) {
                    const match = /^((?:\/[^/?]+)+)\/(\?.*)?$/.exec(req.url);

                    if (!match) {
                        return next();
                    }

                    res.writeHead(307, { Location: match[1] + (match[2] ?? '') }).end();
                },
            });
        };
    },
};

// SITE_OUT_DIR: lets the e2e suite build a second fixture site next to dist/.
export default defineConfig({
    site: 'https://vancura.photos',
    trailingSlash: 'never',
    integrations: [sitemap()],
    vite: { plugins: [tailwindcss(), devServer] },
    outDir: process.env['SITE_OUT_DIR'] ?? 'dist',
});
