export function navMode(input: { animating: boolean; repeat: boolean; reducedMotion: boolean }): 'animate' | 'jump' {
  return input.animating || input.repeat || input.reducedMotion ? 'jump' : 'animate';
}

const inRange = (i: number, length: number): number | null => (i >= 0 && i < length ? i : null);

/** No wrap-around: the first and last photo have no neighbour on the outer side. */
export function neighbours(index: number, length: number): { prev: number | null; next: number | null } {
  return { prev: inRange(index - 1, length), next: inRange(index + 1, length) };
}

/** Current photo first, then the one in the direction of travel, then the one behind. */
export function loadOrder(index: number, direction: 1 | -1, length: number): number[] {
  return [index, index + direction, index - direction].filter((i) => inRange(i, length) !== null);
}
