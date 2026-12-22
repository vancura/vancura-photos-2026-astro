import justifiedLayout from 'justified-layout';

/** A tile's position and size in CSS pixels, relative to the grid. */
export type Box = { top: number; left: number; width: number; height: number };

const GAP = 4;

/** Justified rows: target height 240 px from a 640 px viewport, 160 px below; 4 px gaps, no padding. */
export function layoutGrid(
    ratios: number[],
    containerWidth: number,
    viewportWidth: number,
): { boxes: Box[]; height: number } {
    const { boxes } = justifiedLayout(ratios, {
        containerWidth,
        containerPadding: 0,
        boxSpacing: GAP,
        targetRowHeight: viewportWidth >= 640 ? 240 : 160,
    });

    // A row it cannot justify within tolerance gets its height clamped to 0.5-2x the target and its tiles stretched to
    // the row width, which crops the photos. Tiles never crop: a too-tall row shrinks to the photos' own height, a
    // too-wide tile narrows (the row stays ragged); later rows move by the height difference.
    const out: Box[] = [];

    let shift = 0; // added to every top from here on
    let rowTop = Number.NaN;
    let oldRow = 0;
    let newRow = 0;
    let narrowed = 0; // width taken out of earlier tiles in this row

    boxes.forEach((b, i) => {
        if (b.top !== rowTop) {
            shift += newRow - oldRow;
            [rowTop, oldRow, newRow, narrowed] = [b.top, 0, 0, 0];
        }

        const r = ratios[i] ?? b.width / b.height;
        const off = Math.abs(b.width / b.height / r - 1) > 0.01;
        const width = off && b.width / b.height > r ? b.height * r : b.width;
        const height = off ? width / r : b.height;

        out.push({ top: b.top + shift, left: b.left - narrowed, width, height });

        narrowed += b.width - width;
        oldRow = Math.max(oldRow, b.height);
        newRow = Math.max(newRow, height);
    });

    return { boxes: out, height: out.reduce((h, b) => Math.max(h, b.top + b.height), 0) };
}
