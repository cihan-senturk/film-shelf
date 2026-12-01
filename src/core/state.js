/**
 * Shared application state.
 *
 * ES module bindings are read-only for importers, so anything that more than
 * one module reassigns lives on one of these objects instead of in a `let`.
 */

import { getPref } from './prefs.js';

/** Global interaction flags. */
export const state = {
  open: null,          // the open detail view: { i, c, bd, panel, anims, ... }
  busy: false,         // an animation that must not be interrupted is running
  switching: false,    // a year-to-year room transition is running
  camMoving: false,    // the camera is gliding between views
  slow: false,         // dev toggle: 4× slower animations
  /* Less motion: the user's setting, or the system's "reduce motion" preference. */
  reduced: getPref('reducedMotion', matchMedia('(prefers-reduced-motion: reduce)').matches),
};

/** Pointer / dialog state shared across modules. */
export const ui = {
  scale: 1,              // current camera scale of the bookcase strip
  carry: null,           // a book being dragged or placed ("Where should it go?")
  pending: null,         // pointer pressed on a book, not yet a drag
  suppressClick: false,  // swallow the click that ends a drag
  lastCarryEnd: 0,       // timestamp of the last drop (avoids stray clicks)
  modal: null,           // the open modal dialog
  pointer: { x: innerWidth / 2, y: innerHeight / 2 },
};

/** Every book in the library, across all years. Deleted books keep their slot (flagged) so indices stay stable. */
export const films = [];
/** Films to watch later (not on a shelf yet): { uid, id, title, …, posters, color, addedAt }. */
export const watchlist = [];

/** The year "room" currently on screen: one or more bookcases side by side. */
export const room = { year: new Date().getFullYear(), cases: 1 };

/** Camera: overview of one bookcase, or zoomed into a single bay. */
export const cam = { zoomed: false, bay: 0, case: 0, y: 0, t: 0, tall: false };   // tall: bays stacked (narrow screens)

/* DOM registries for the current room. Rows and bays are numbered continuously across the room's bookcases. */
export const rowEls = [], bookEls = [], bayEls = [], caseEls = [];

/** Scale an animation duration by the "slow motion" dev toggle. */
export const dur = ms => ms * (state.slow ? 4 : 1);
