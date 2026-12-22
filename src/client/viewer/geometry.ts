/** A position and size in CSS pixels, relative to the viewer. */
export type Rect = { x: number; y: number; width: number; height: number };

type Size = { width: number; height: number };

/** The `w` of the smallest source covering `cssWidth` device pixels, else the largest. */
export function pickSource(sources: { w: number }[], cssWidth: number, dpr: number): number {
    const ws = sources.map((s) => s.w).sort((a, b) => a - b);

    return ws.find((w) => w >= cssWidth * dpr) ?? ws.at(-1) ?? 0;
}

/** fill: cover, offset like CSS object-position percentages; fit: contain, centred. */
export function fitRect(img: Size, view: Size, mode: 'fill' | 'fit', focus: [number, number]): Rect {
    const ratios = [view.width / img.width, view.height / img.height];
    const scale = mode === 'fill' ? Math.max(...ratios) : Math.min(...ratios);
    const [fx, fy] = mode === 'fill' ? focus : [0.5, 0.5];
    const width = img.width * scale;
    const height = img.height * scale;

    return { x: (view.width - width) * fx, y: (view.height - height) * fy, width, height };
}
