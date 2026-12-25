import { expect, test } from 'vitest';
import { classifyGesture, resist, zoneAt } from '../../src/client/viewer/gestures';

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

test('mouse drag up swipes', () =>
    expect(classifyGesture({ ...base, pointerType: 'mouse', dy: -300, dtMs: 600 })).toEqual({
        kind: 'swipe',
        dir: 'up',
    }));

test('mouse drag down swipes', () =>
    expect(classifyGesture({ ...base, pointerType: 'mouse', dy: 300, dtMs: 600 })).toEqual({
        kind: 'swipe',
        dir: 'down',
    }));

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

test('a drag that leads nowhere starts at the speed of the pointer and slows to a stop', () => {
    expect(resist(0, 1000)).toBe(0);
    expect(resist(1, 1000)).toBeCloseTo(1, 1);
    expect(resist(200, 1000)).toBe(100);
    expect(resist(-200, 1000)).toBe(-100);

    // Ever less for the same 100 px of pointer travel, and never past a fifth of the screen.
    const steps = [0, 100, 200, 300, 400].map((px) => resist(px + 100, 1000) - resist(px, 1000));

    expect(steps).toEqual([...steps].sort((a, b) => b - a));
    expect(resist(100_000, 1000)).toBeLessThan(200);
});

test('a drag keeps the direction it started in', () => {
    const drift = { ...base, dx: 400, dy: 200, dtMs: 600 };

    expect(classifyGesture({ ...drift, axis: 'y' })).toEqual({ kind: 'swipe', dir: 'down' });
    expect(classifyGesture({ ...drift, axis: 'x' })).toEqual({ kind: 'swipe', dir: 'right' });
    expect(classifyGesture({ ...drift, dy: 40, axis: 'y' })).toEqual({ kind: 'none' });
});

test('a drag that came back to its start is not a tap', () =>
    expect(classifyGesture({ ...base, dx: 2, dy: 2, axis: 'y' })).toEqual({ kind: 'none' }));
