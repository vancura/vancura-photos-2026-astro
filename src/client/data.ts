import type { ClientPhoto } from '../lib/client-photo';

let cache: Promise<ClientPhoto[]> | undefined;

export function loadPhotos(): Promise<ClientPhoto[]> {
  cache ??= fetch('/photos.json')
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json() as Promise<ClientPhoto[]>;
    })
    .catch((e: unknown) => {
      cache = undefined;
      throw new Error(`Could not load /photos.json: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
    });
  return cache;
}
