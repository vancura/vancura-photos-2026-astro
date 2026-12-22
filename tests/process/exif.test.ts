import { expect, test } from 'vitest';
import { shutterText } from '../../scripts/process/exif';

test.each([
    [1 / 8000, '1/8000'],
    [1 / 250, '1/250'],
    [1 / 3, '1/3'],
    [0.4, '0.4'],
    [0.5, '1/2'],
    [0.6, '0.6'],
    [0.8, '0.8'],
    [2, '2'],
])('shutterText(%f) is %s', (seconds, text) => {
    expect(shutterText(seconds)).toBe(text);
});
