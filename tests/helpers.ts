import { fileURLToPath } from 'node:url';

export function fixturePaths(name: string) {
    const root = fileURLToPath(new URL(`./fixtures/site/${name}/`, import.meta.url));

    return { photosDir: `${root}photos`, manifestPath: `${root}manifest.json`, albumsPath: `${root}albums.yaml` };
}
