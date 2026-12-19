import { toClientPhoto } from '../lib/client-photo';
import { loadPhotos } from '../lib/site';

export async function GET() {
  return Response.json((await loadPhotos()).map(toClientPhoto));
}
