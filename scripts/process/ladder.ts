/** The widths, in pixels, that each photo is rendered at. */
export const WIDTH_LADDER = [320, 480, 640, 960, 1600, 2560, 3840] as const;

/** Ladder widths below the source width, plus the source width itself (capped at 3840); never upscales. */
export function ladderFor(sourceWidth: number): number[] {
    const top = Math.min(sourceWidth, WIDTH_LADDER[WIDTH_LADDER.length - 1] ?? sourceWidth);

    return [...WIDTH_LADDER.filter((w) => w < top), top];
}
