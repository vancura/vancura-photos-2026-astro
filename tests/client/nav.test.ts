import { expect, test } from 'vitest';
import { loadOrder, navMode, neighbours } from '../../src/client/viewer/nav';

test('navMode', () => {
    expect(navMode({ animating: false, repeat: false, reducedMotion: false })).toBe('animate');
    expect(navMode({ animating: true, repeat: false, reducedMotion: false })).toBe('jump');
    expect(navMode({ animating: false, repeat: true, reducedMotion: false })).toBe('jump');
    expect(navMode({ animating: false, repeat: false, reducedMotion: true })).toBe('jump');
});

test('no wrap at the ends', () => {
    expect(neighbours(0, 3)).toEqual({ prev: null, next: 1 });
    expect(neighbours(2, 3)).toEqual({ prev: 1, next: null });
    expect(neighbours(0, 1)).toEqual({ prev: null, next: null });
});

test('loadOrder follows direction', () => {
    expect(loadOrder(5, 1, 10)).toEqual([5, 6, 4]);
    expect(loadOrder(5, -1, 10)).toEqual([5, 4, 6]);
    expect(loadOrder(0, -1, 10)).toEqual([0, 1]);
    expect(loadOrder(9, 1, 10)).toEqual([9, 8]);
});
