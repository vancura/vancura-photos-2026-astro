import { createHash } from 'node:crypto';

export const hash8 = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex').slice(0, 8);

export const outputName = (slug: string, width: number | 'og', bytes: Buffer): string =>
  `${slug}-${width}-${hash8(bytes)}.jpg`;
