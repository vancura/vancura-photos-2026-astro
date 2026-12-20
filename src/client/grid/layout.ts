import justifiedLayout from 'justified-layout';

export type Box = { top: number; left: number; width: number; height: number };

/** Justified rows: target height 240 px from a 640 px viewport, 160 px below; 4 px gaps, no padding. */
export function layoutGrid(ratios: number[], containerWidth: number, viewportWidth: number): { boxes: Box[]; height: number } {
  const { boxes, containerHeight } = justifiedLayout(ratios, {
    containerWidth,
    containerPadding: 0,
    boxSpacing: 4,
    targetRowHeight: viewportWidth >= 640 ? 240 : 160,
  });
  return { boxes: boxes.map(({ top, left, width, height }) => ({ top, left, width, height })), height: containerHeight };
}
