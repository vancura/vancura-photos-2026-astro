import { expect, test } from 'vitest';
import { classifyGesture, zoneAt } from '../../src/client/viewer/gestures';

const base = { startX: 500, dx: 0, dy: 0, dtMs: 100, width: 1000, height: 800, pointerType: 'touch' as const };

test('tap zones', () => {
    expect(classifyGesture({ ...base, startX: 100 })).toEqual({ kind: 'tap', zone: 'left' });
    expect(classifyGesture({ ...base, startX: 500 })).toEqual({ kind: 'tap', zone: 'centre' });
    expect(classifyGesture({ ...base, startX: 900 })).toEqual({ kind: 'tap', zone: 'right' });
});

test('swipes by distance and by flick', () => {
    expect(classifyGesture({ ...base, dx: -250, dtMs: 600 })).toEqual({ kind: 'swipe', dir: 'left' });
    expect(classifyGesture({ ...base, dx: 60, dtMs: 100 })).toEqual({ kind: 'swipe', dir: 'right' });
    expect(classifyGesture({ ...base, dy: 200, dtMs: 600 })).toEqual({ kind: 'swipe', dir: 'down' });
});

test('mouse vertical drag does nothing', () =>
    expect(classifyGesture({ ...base, pointerType: 'mouse', dy: 300, dtMs: 600 })).toEqual({ kind: 'none' }));

test('slow short drag is none', () =>
    expect(classifyGesture({ ...base, dx: 40, dtMs: 600 })).toEqual({ kind: 'none' }));

test('long press is not a tap', () => expect(classifyGesture({ ...base, dtMs: 500 })).toEqual({ kind: 'none' }));

test('a 10 px move is no longer a tap', () =>
    expect(classifyGesture({ ...base, dx: 10, dtMs: 600 })).toEqual({ kind: 'none' }));

test('swipe up by flick, pen counts as touch', () =>
    expect(classifyGesture({ ...base, pointerType: 'pen', dy: -60, dtMs: 100 })).toEqual({ kind: 'swipe', dir: 'up' }));

test('mouse horizontal drag swipes', () =>
    expect(classifyGesture({ ...base, pointerType: 'mouse', dx: 300, dy: 20, dtMs: 600 })).toEqual({
        kind: 'swipe',
        dir: 'right',
    }));

test('edge zones are the outer 20%', () => {
    expect(zoneAt(0.199)).toBe('left');
    expect(zoneAt(0.2)).toBe('centre');
    expect(zoneAt(0.8)).toBe('centre');
    expect(zoneAt(0.801)).toBe('right');
});
