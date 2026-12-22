import { afterEach, describe, expect, test, vi } from 'vitest';
import { historyStep, initialState, urlFor, viewFromPath } from '../../src/client/router';
import type { HistoryState, View } from '../../src/client/router';

const st = (kind: 'photo' | 'grid', openedFromGrid = false): HistoryState => ({
    view: kind === 'photo' ? { kind: 'photo', slug: 'a' } : { kind: 'grid' },
    openedFromGrid,
});

const photo = (slug: string): View => ({ kind: 'photo', slug });

describe('historyStep', () => {
    test('photo to photo replaces', () => expect(historyStep(st('photo', false), photo('b'))).toBe('replace'));

    test('grid to photo pushes', () => expect(historyStep(st('grid'), photo('a'))).toBe('push'));

    test('photo opened from grid goes back to grid', () =>
        expect(historyStep(st('photo', true), { kind: 'grid' })).toBe('back'));

    test('photo entered directly pushes grid', () =>
        expect(historyStep(st('photo', false), { kind: 'grid' })).toBe('push'));

    test('same view replaces', () => {
        expect(historyStep(st('grid'), { kind: 'grid' })).toBe('replace');
        expect(historyStep(st('photo'), photo('a'))).toBe('replace');
    });
});

describe('urlFor / viewFromPath', () => {
    test('urlFor', () => {
        expect(urlFor(photo('a-b'))).toBe('/photos/a-b');
        expect(urlFor({ kind: 'grid' })).toBe('/photos');
    });

    test('viewFromPath', () => {
        expect(viewFromPath('/photos/a-b')).toEqual({ kind: 'photo', slug: 'a-b' });
        expect(viewFromPath('/photos')).toEqual({ kind: 'grid' });
        expect(viewFromPath('/contact')).toBeNull();
    });

    test('viewFromPath returns null for a malformed escape instead of throwing', () => {
        expect(viewFromPath('/photos/%E0')).toBeNull();
        expect(viewFromPath('/photos/a%20b')).toEqual({ kind: 'photo', slug: 'a b' });
    });
});

describe('loadPhotos', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.resetModules();
    });

    test('fetches once and caches', async () => {
        const fetchMock = vi.fn(async () => new Response('[]'));

        vi.stubGlobal('fetch', fetchMock);

        const { loadPhotos } = await import('../../src/client/data');

        await loadPhotos();
        await loadPhotos();

        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    test('rejects clearly on failure and does not cache the failure', async () => {
        const fetchMock = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(new Response('[]'));

        vi.stubGlobal('fetch', fetchMock);

        const { loadPhotos } = await import('../../src/client/data');

        await expect(loadPhotos()).rejects.toThrow(/photos\.json/);
        await expect(loadPhotos()).resolves.toEqual([]);

        expect(fetchMock).toHaveBeenCalledTimes(2);
    });
});

describe('initialState', () => {
    test('reload keeps openedFromGrid when the stored view matches the page', () => {
        const stored = st('photo', true);

        expect(initialState(stored, { kind: 'photo', slug: 'a' })).toBe(stored);
    });

    test('mismatched stored state falls back', () => {
        expect(initialState(st('photo', true), photo('b'))).toEqual({ view: photo('b'), openedFromGrid: false });
        expect(initialState(st('grid'), photo('a'))).toEqual({ view: photo('a'), openedFromGrid: false });
    });

    test('malformed stored state falls back', () => {
        const fresh = { view: photo('a'), openedFromGrid: false };

        for (const bad of [
            null,
            undefined,
            'x',
            {},
            { view: { kind: 'photo' }, openedFromGrid: true },
            { view: { kind: 'nope' }, openedFromGrid: true },
            { view: { kind: 'grid' }, openedFromGrid: 'yes' },
        ]) {
            expect(initialState(bad, photo('a'))).toEqual(fresh);
        }
    });
});
