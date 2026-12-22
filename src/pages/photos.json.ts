import { toClientPhoto } from '../lib/client-photo';
import { loadPhotos } from '../lib/site';

/** Builds /photos.json, the photo list the client loads (src/client/data.ts). */
export async function GET() {
    return Response.json((await loadPhotos()).map(toClientPhoto));
}
