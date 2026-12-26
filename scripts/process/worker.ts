import type { PhotoMeta } from '../../src/content/schema';
import { renderPhoto } from './render';
import type { PhotoSource } from './scan';

/** What pool.ts sends to a worker process: one photo to render. */
export type Job = { source: PhotoSource; meta: PhotoMeta };

/** What the worker answers. */
export type Reply = { rendered: Awaited<ReturnType<typeof renderPhoto>> } | { error: unknown };

process.on('message', async ({ source, meta }: Job) => {
    const reply: Reply = await renderPhoto(source, meta).then(
        (rendered) => ({ rendered }),
        (error: unknown) => ({ error }),
    );

    // the pool was closed while this photo rendered: nobody is waiting for it
    if (process.connected) {
        process.send?.(reply);
    }
});
