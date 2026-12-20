import { expect, test } from 'vitest';
import type { Manifest } from '../../src/content/schema';
import { DEFAULT_IMAGE_ORIGIN, resolveImageOrigin, staleNames, toEntry } from '../../scripts/process/manifest';
import { r2Store } from '../../scripts/process/upload';

const entry = (slug: string, names: string[]) => ({
  slug,
  width: 1,
  height: 1,
  hdr: false,
  thumbhash: '',
  sources: names
    .filter((n) => !n.includes('-og-'))
    .map((n, i) => ({ w: i + 1, url: `https://img.vancura.photos/${n}` })),
  og: `https://img.vancura.photos/${names.find((n) => n.includes('-og-')) ?? ''}`,
  inputHash: 'x',
});
const m = (names: string[]): Manifest => ({ version: 1, photos: [entry('a', names)] });

test('staleNames', () => {
  expect(staleNames(m(['a-480-1.jpg', 'a-og-1.jpg']), m(['a-480-2.jpg', 'a-og-1.jpg']))).toEqual(['a-480-1.jpg']);
});

test('toEntry builds urls and sorts sources by width', () => {
  const bytes = Buffer.alloc(0);
  const e = toEntry(
    'a',
    {
      files: [
        { name: 'a-960-2.jpg', width: 960, bytes },
        { name: 'a-og-3.jpg', width: 'og', bytes },
        { name: 'a-480-1.jpg', width: 480, bytes },
      ],
      width: 960,
      height: 640,
      thumbhash: 'th',
    },
    'h',
    true,
  );
  expect(e.sources).toEqual([
    { w: 480, url: 'https://img.vancura.photos/a-480-1.jpg' },
    { w: 960, url: 'https://img.vancura.photos/a-960-2.jpg' },
  ]);
  expect(e.og).toBe('https://img.vancura.photos/a-og-3.jpg');
  expect(e.hdr).toBe(true);
});

test('missing R2 env names every missing variable', () => {
  expect(() => r2Store({})).toThrow(/R2_ACCOUNT_ID.*R2_ACCESS_KEY_ID.*R2_SECRET_ACCESS_KEY.*R2_BUCKET/s);
});

test('image origin defaults to the production host when unset', () => {
  expect(resolveImageOrigin({})).toBe(DEFAULT_IMAGE_ORIGIN);
  expect(DEFAULT_IMAGE_ORIGIN).toBe('https://img.vancura.photos/');
});

test('image origin accepts an http(s) URL with trailing slash', () => {
  expect(resolveImageOrigin({ IMAGE_ORIGIN: 'http://192.168.1.5:4401/' })).toBe('http://192.168.1.5:4401/');
});

test.each(['', 'http://192.168.1.5:8080', 'ftp://host/', 'garbage'])('image origin %j is rejected', (v) => {
  expect(() => resolveImageOrigin({ IMAGE_ORIGIN: v })).toThrow(/IMAGE_ORIGIN/);
});

test('staleNames is independent of the origin', () => {
  const lan: Manifest = {
    version: 1,
    photos: [{ ...entry('a', ['a-480-1.jpg']), sources: [{ w: 1, url: 'http://10.0.0.1:4401/a-480-1.jpg' }] }],
  };
  expect(staleNames(lan, m(['a-480-2.jpg']))).toEqual(['a-480-1.jpg']);
});
