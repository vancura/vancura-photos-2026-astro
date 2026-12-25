/**
 * Hides the focus outline (`data-focus` in global.css) until Tab or an arrow key is pressed, and again on a click or
 * touch. The browser's own `:focus-visible` is not enough: it also shows the outline when a script moves the focus after
 * any key, such as Esc closing a photo opened with the mouse.
 */
const { dataset } = document.documentElement;

const hide = (): void => {
    dataset['focus'] = 'hidden';
};

// Someone who pressed Tab before this script ran keeps the outline.
if (!document.querySelector(':focus-visible')) {
    hide();
}

// Capture: before any handler moves the focus or stops the event.
addEventListener('pointerdown', hide, { capture: true });

addEventListener(
    'keydown',
    (e) => {
        // Option+Tab is how Safari moves between links by default; Alt+Left is the browser's Back on Windows.
        const moves = e.key === 'Tab' || (e.key.startsWith('Arrow') && !e.altKey);

        if (moves && !e.ctrlKey && !e.metaKey) {
            delete dataset['focus'];
        }
    },
    { capture: true },
);
