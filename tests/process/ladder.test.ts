import { expect, test } from 'vitest';
import { ladderFor } from '../../scripts/process/ladder';

test('ladder never upscales and ends at the source width', () => {
    expect(ladderFor(8192)).toEqual([320, 480, 640, 960, 1600, 2560, 3840]);
    expect(ladderFor(3000)).toEqual([320, 480, 640, 960, 1600, 2560, 3000]);
    expect(ladderFor(2560)).toEqual([320, 480, 640, 960, 1600, 2560]);
    expect(ladderFor(500)).toEqual([320, 480, 500]);
    expect(ladderFor(300)).toEqual([300]);
});
