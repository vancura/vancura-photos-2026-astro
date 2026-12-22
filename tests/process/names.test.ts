import { expect, test } from 'vitest';
import { hash8, outputName } from '../../scripts/process/names';

test('outputName uses the first 8 hex of sha256', () => {
    expect(hash8(Buffer.from('x'))).toBe('2d711642');
    expect(outputName('a-b', 960, Buffer.from('x'))).toBe('a-b-960-2d711642.jpg');
    expect(outputName('a-b', 'og', Buffer.from('x'))).toBe('a-b-og-2d711642.jpg');
});
