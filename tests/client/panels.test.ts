import { expect, test, vi } from 'vitest';
import { readPanelsVisible, writePanelsVisible } from '../../src/client/viewer/panels';

test('panels default visible and survive storage errors', () => {
    expect(readPanelsVisible({ getItem: () => null })).toBe(true);
    expect(
        readPanelsVisible({
            getItem: () => {
                throw new Error('denied');
            },
        }),
    ).toBe(true);
    expect(readPanelsVisible({ getItem: () => 'false' })).toBe(false);
    expect(readPanelsVisible({ getItem: () => 'true' })).toBe(true);
});

test('writePanelsVisible stores the choice and only warns when storage throws', () => {
    const setItem = vi.fn();

    writePanelsVisible({ setItem }, false);

    expect(setItem).toHaveBeenCalledWith('panels-visible', 'false');

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    expect(() =>
        writePanelsVisible(
            {
                setItem: () => {
                    throw new DOMException('full', 'QuotaExceededError');
                },
            },
            true,
        ),
    ).not.toThrow();

    expect(warn).toHaveBeenCalledOnce();

    warn.mockRestore();
});
