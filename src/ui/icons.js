/**
 * Small line icons as inline SVG, drawn on a 16×16 grid with their visual centre at (8, 8), so they
 * sit exactly in the middle of round buttons. (Text glyphs like × ▶ ‹ › ride high or low depending
 * on the font, and ▶ turns into a colour emoji on iOS.)
 */
const svg = body => `<svg class="ic" viewBox="0 0 16 16" aria-hidden="true" focusable="false">${body}</svg>`;
const line = 'fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"';

export const ICON = {
  close: svg(`<path d="M3.75 3.75l8.5 8.5M12.25 3.75l-8.5 8.5" ${line}/>`),
  /* The triangle's centroid (not its box) is at the centre, which is where the eye puts it. */
  play: svg('<path d="M5.4 3.1v9.8l7.8-4.9z" fill="currentColor"/>'),
  prev: svg(`<path d="M10.5 2.75L5.5 8l5 5.25" ${line}/>`),
  next: svg(`<path d="M5.5 2.75l5 5.25-5 5.25" ${line}/>`),
};
