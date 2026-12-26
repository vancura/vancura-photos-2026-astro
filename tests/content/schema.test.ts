import { expect, test } from 'vitest';
import { PhotoMetaSchema } from '../../src/content/schema';

test('accepts minimal yaml and fills defaults', () => {
    const m = PhotoMetaSchema.parse({ title: 'Žižkov v mlze', date: '2023-11-02', alt: 'Fog' });

    expect(m.focus).toEqual([0.5, 0.5]);
    expect(m.draft).toBe(false);
});

test('shutter written as a number becomes a string', () => {
    expect(PhotoMetaSchema.parse({ title: 't', date: '2023-01-01', alt: 'a', shutter: 2 }).shutter).toBe('2');
});

test('rejects unknown keys and bad dates', () => {
    expect(() => PhotoMetaSchema.parse({ title: 't', date: '2023-1-1', alt: 'a' })).toThrow();
    expect(() => PhotoMetaSchema.parse({ title: 't', date: '2023-01-01', alt: 'a', gps: 1 })).toThrow();
});

test('rejects impossible calendar dates', () => {
    for (const date of ['2024-13-45', '2024-02-30', '2023-02-29']) {
        expect(() => PhotoMetaSchema.parse({ title: 't', date, alt: 'a' })).toThrow('not a real calendar date');
    }

    expect(PhotoMetaSchema.parse({ title: 't', date: '2024-02-29', alt: 'a' }).date).toBe('2024-02-29');
});

test('an empty blurb line means no blurb', () => {
    expect(PhotoMetaSchema.parse({ title: 't', date: '2023-01-01', alt: 'a', blurb: null }).blurb).toBeUndefined();
});

test('date and location are optional, also as empty lines', () => {
    const none = PhotoMetaSchema.parse({ title: 't', alt: 'a' });
    const empty = PhotoMetaSchema.parse({ title: 't', alt: 'a', date: null, location: null });

    for (const m of [none, empty]) {
        expect(m.date).toBeUndefined();
        expect(m.location).toBeUndefined();
    }

    expect(PhotoMetaSchema.parse({ title: 't', alt: 'a', location: 'Berlin' }).location).toBe('Berlin');
});

test('published is optional, also as an empty line, and must be a real calendar date', () => {
    expect(PhotoMetaSchema.parse({ title: 't', alt: 'a' }).published).toBeUndefined();
    expect(PhotoMetaSchema.parse({ title: 't', alt: 'a', published: null }).published).toBeUndefined();
    expect(PhotoMetaSchema.parse({ title: 't', alt: 'a', published: '2026-12-26' }).published).toBe('2026-12-26');

    expect(() => PhotoMetaSchema.parse({ title: 't', alt: 'a', published: '2026-02-30' })).toThrow(
        'not a real calendar date',
    );
});

test('black panels are off by default and set one by one', () => {
    const none = PhotoMetaSchema.parse({ title: 't', alt: 'a' });
    const top = PhotoMetaSchema.parse({ title: 't', alt: 'a', top_panel_black: true });

    expect([none.top_panel_black, none.bottom_panel_black]).toEqual([false, false]);
    expect([top.top_panel_black, top.bottom_panel_black]).toEqual([true, false]);
});
