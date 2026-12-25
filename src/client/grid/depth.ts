/** The size of the grid when it is furthest back, behind a photo that has only just started to move down. */
const BACK_SCALE = 0.92;

/** How black the grid is then: a third of it still shows. */
const BACK_SHADE = 0.67;

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

/**
 * Black over the grid and under the photo. Never a CSS filter, and no opacity on the grid itself: its images are HDR
 * gain maps.
 */
const shade = document.createElement('div');

shade.className = 'grid-shade pointer-events-none fixed inset-0 bg-black';

let running: Animation[] = [];

const parts = (): NodeListOf<HTMLElement> => document.querySelectorAll('.grid-header, main[data-view=grid]');

/**
 * `nearness`: 0 is furthest back and darkest, 1 or more (the photo is off the screen) is the grid as it always looks;
 * below 0 (a drag up) it is all black. Reduced motion only fades.
 */
const scaleAt = (nearness: number): string =>
    `scale(${reducedMotion.matches ? 1 : BACK_SCALE + (1 - BACK_SCALE) * Math.min(1, Math.max(0, nearness))})`;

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
