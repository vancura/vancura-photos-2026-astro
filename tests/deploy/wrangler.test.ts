import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

const path = fileURLToPath(new URL('../../wrangler.jsonc', import.meta.url));
const source = readFileSync(path, 'utf8').replace(/^\s*\/\/.*$/gm, '');
const config: unknown = JSON.parse(source);

test('wrangler assets serve pages without a trailing slash', () => {
  expect(config).toMatchObject({
    assets: { directory: './dist', html_handling: 'drop-trailing-slash' },
  });
});

test('hashed build assets are cached for a year', () => {
  const headers = readFileSync(fileURLToPath(new URL('../../public/_headers', import.meta.url)), 'utf8');
  expect(headers).toMatch(/^\/_astro\/\*\n\s+Cache-Control: public, max-age=31536000, immutable$/m);
});
