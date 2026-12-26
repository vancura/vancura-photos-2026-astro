import { type ChildProcess, fork } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import type { renderPhoto } from './render';
import type { Job, Reply } from './worker';

const WORKER = fileURLToPath(new URL('./worker.ts', import.meta.url));

/** Sends one photo to a worker process and waits for its answer; a worker that dies fails the photo. */
async function ask(worker: ChildProcess, job: Job): ReturnType<typeof renderPhoto> {
    const listeners = new AbortController();
    const { signal } = listeners;

    try {
        const answered = once(worker, 'message', { signal });
        const died = once(worker, 'exit', { signal }).then(([code, killedBy]) => {
            throw new Error(`render worker stopped (${killedBy ?? `exit code ${code}`})`);
        });

        worker.send(job);

        const [reply] = (await Promise.race([answered, died])) as [Reply];

        if ('error' in reply) {
            throw reply.error;
        }

        return reply.rendered;
    } finally {
        listeners.abort();
    }
}

/**
 * `renderPhoto` spread over up to `size` processes, started when needed; further photos wait for a free one. Processes
 * and not one process with many photos at once, because the per-pixel loops block Node's only JavaScript thread.
 * `close` lets a photo that is still rendering finish and clean up its temporary files, but drops the result.
 */
export function renderPool(size: number): { render: typeof renderPhoto; close: () => void } {
    const workers: ChildProcess[] = [];
    const idle: ChildProcess[] = [];
    const waiting: ((worker: ChildProcess) => void)[] = [];

    const start = (): ChildProcess => {
        // 'advanced' passes the image Buffers as they are, not as JSON
        const worker = fork(WORKER, { execArgv: ['--import', 'tsx'], serialization: 'advanced' });

        workers.push(worker);

        return worker;
    };

    return {
        async render(source, meta) {
            const worker =
                idle.pop() ??
                (workers.length < size ? start() : await new Promise<ChildProcess>((free) => waiting.push(free)));

            try {
                return await ask(worker, { source, meta });
            } finally {
                const alive = worker.connected && worker.exitCode === null && worker.signalCode === null;

                if (!alive) {
                    workers.splice(workers.indexOf(worker), 1); // the photos behind it get a new one
                }

                const next = waiting.shift();

                if (next) {
                    next(alive ? worker : start());
                } else if (alive) {
                    idle.push(worker);
                }
            }
        },

        close() {
            for (const worker of workers) {
                if (worker.connected) {
                    worker.disconnect();
                }
            }
        },
    };
}
