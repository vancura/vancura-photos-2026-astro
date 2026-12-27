import { fork } from 'node:child_process';
import { once } from 'node:events';
import { readdirSync } from 'node:fs';
import { readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, expect, test, vi } from 'vitest';
import { renderPool } from '../../scripts/process/pool';
import { renderPhoto } from '../../scripts/process/render';
import type { PhotoMeta } from '../../src/content/schema';
import { fixtureHdrPair, fixtureSdrJpgWithGps, removeFixtures } from './fixtures';

const meta = { focus: [0.5, 0.5] } as PhotoMeta;

afterAll(removeFixtures);

test('worker processes return the same files as renderPhoto, also for more photos than workers', async () => {
    const sources = [
        await fixtureSdrJpgWithGps(600, 400),
        await fixtureHdrPair(500, 300),
        await fixtureHdrPair(64, 64),
    ];
    const pool = renderPool(2);

    try {
        const pooled = await Promise.all(sources.map((s) => pool.render(s, meta)));

        for (const [i, source] of sources.entries()) {
            expect(pooled[i]).toEqual(await renderPhoto(source, meta));
        }
    } finally {
        pool.close();
    }
}, 60_000);

test('a photo that cannot be rendered reports why, and its worker takes the next one', async () => {
    const pool = renderPool(1);

    try {
        const bad = pool.render(await fixtureSdrJpgWithGps(600, 400, 'srgb'), meta);

        await expect(bad).rejects.toThrow(/fixture: sdr\.jpg.*Display P3/);

        const good = await pool.render(await fixtureSdrJpgWithGps(600, 400), meta);

        expect(good.width).toBe(600);
    } finally {
        pool.close();
    }
});

test('a worker process that dies fails its own photo, and the waiting one gets a new process', async () => {
    const source = await fixtureSdrJpgWithGps(64, 64);

    vi.stubEnv('NODE_OPTIONS', '--no-such-option'); // node refuses to start

    const pool = renderPool(1);

    try {
        const first = pool.render(source, meta);
        const second = pool.render(source, meta);

        vi.unstubAllEnvs(); // the first process has been started, the second one starts normally

        await expect(first).rejects.toThrow(/render worker stopped/);

        expect((await second).width).toBe(64);
    } finally {
        vi.unstubAllEnvs();
        pool.close();
    }
});

test('a worker stopped by Ctrl-C in the middle of an encode removes its temporary folder', async () => {
    const source = await fixtureHdrPair(64, 64);
    const slowEncoder = join(source.dir, 'encoder.sh');

    await writeFile(slowEncoder, '#!/bin/sh\nexec sleep 3\n', { mode: 0o755 });

    const worker = fork('scripts/process/worker.ts', {
        execArgv: ['--import', 'tsx'],
        serialization: 'advanced',
        env: { ...process.env, TMPDIR: source.dir, ULTRAHDR_APP: slowEncoder },
    });
    const folders = async () => (await readdir(source.dir)).filter((n) => n.startsWith('uhdr-'));

    try {
        const stopped = once(worker, 'exit');

        worker.send({ source, meta });
        await vi.waitFor(async () => expect(await folders()).toHaveLength(1), { timeout: 4000 });
        worker.kill('SIGINT');

        expect(await stopped).toEqual([null, 'SIGINT']);
        expect(await folders()).toEqual([]);
    } finally {
        worker.kill('SIGKILL');
    }
});

// The gap this closes is microseconds wide, so a real signal would hit it only now and then.
test('the Ctrl-C cleanup listens before the temporary folder exists', async () => {
    const source = await fixtureHdrPair(64, 64);
    const seen: string[][] = [];

    const look = (event: string | symbol) => {
        if (event === 'SIGINT') {
            seen.push(readdirSync(source.dir).filter((n) => n.startsWith('uhdr-')));
        }
    };

    vi.stubEnv('TMPDIR', source.dir);
    process.on('newListener', look);

    try {
        await renderPhoto(source, meta);

        expect(seen).toEqual([[]]);
    } finally {
        process.off('newListener', look);
        vi.unstubAllEnvs();
    }
});
