/** The size of the grid when it is furthest back, behind a photo that has only just started to move down. */
const BACK_SCALE = 0.92;

/** How black the grid is then: a third of it still shows. */
const BACK_SHADE = 0.67;

/**
 * The size of the grid while it loads behind the photo for the glimpse. Chrome counts a covered image too when it looks
 * for the largest paint of the page (LCP), so a thumbnail would make the page look slow. It counts an image once, at the
 * size it is first painted; one that is transparent or off the screen then would count when it shows.
 */
const LOADING_SCALE = 0.01;

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

/** Black over the grid and under the photo, instead of a CSS filter or opacity on the grid itself. */
const shade = document.createElement('div');

shade.className = 'grid-shade pointer-events-none fixed inset-0 bg-black';

let running: Animation[] = [];

const parts = (): NodeListOf<HTMLElement> => document.querySelectorAll('.grid-header, main[data-view=grid]');

/**
 * `nearness`: 0 is furthest back and darkest, 1 or more (the photo is off the screen) is the grid as it always looks;
 * below 0 (a drag up) it is all black. Reduced motion only fades.
 */
const scaleAt = (nearness: number): string => {
    if ('loadingGrid' in document.documentElement.dataset) {
        return `scale(${LOADING_SCALE})`;
    }

    return `scale(${reducedMotion.matches ? 1 : BACK_SCALE + (1 - BACK_SCALE) * Math.min(1, Math.max(0, nearness))})`;
};

/** Where on the screen a point of the grid is when the grid is furthest back; `y` is where it is normally. */
export const backY = (y: number): number => innerHeight / 2 + (y - innerHeight / 2) * BACK_SCALE;

const shadeAt = (nearness: number): string => String(nearness < 0 ? 1 : BACK_SHADE * (1 - Math.min(1, nearness)));

/** Puts the grid behind `photo` at a depth. */
export function setDepth(photo: Element, nearness: number): void {
    if (!shade.isConnected) {
        photo.before(shade);

        // Header and grid shrink as one page, towards the middle of the screen. Measured once: a drag does not scroll.
        for (const el of parts()) {
            el.style.transformOrigin = `${innerWidth / 2}px ${scrollY + innerHeight / 2 - el.offsetTop}px`;
        }
    }

    shade.style.opacity = shadeAt(nearness);

    for (const el of parts()) {
        el.style.transform = scaleAt(nearness);
    }
}

/** Moves the grid from one depth to another, in step with the photo sliding over it. */
export function slideDepth(from: number, to: number, timing: KeyframeAnimationOptions): void {
    running = [
        shade.animate([{ opacity: shadeAt(from) }, { opacity: shadeAt(to) }], timing),
        ...[...parts()].map((el) => el.animate([{ transform: scaleAt(from) }, { transform: scaleAt(to) }], timing)),
    ];
}

/** Puts the grid back to normal, at once. */
export function clearDepth(): void {
    for (const a of running) {
        a.cancel();
    }

    running = [];

    shade.remove();

    for (const el of parts()) {
        el.style.transformOrigin = '';
        el.style.transform = '';
    }
}
