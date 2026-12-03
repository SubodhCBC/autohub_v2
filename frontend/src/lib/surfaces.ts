/**
 * Global outer-card surface — every card, panel and table card uses this so the
 * product has one consistent elevation and hover behaviour: a crisp 1px hairline,
 * a soft layered shadow (--shadow-card) and a faint inner top highlight. On hover
 * the border firms up and the shadow deepens (--shadow-card-hover).
 */
export const cardSurface =
  "relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-card ring-1 ring-white/60 ring-inset transition-[box-shadow,border-color,translate,scale] duration-300 ease-spring hover:border-slate-300/80 hover:shadow-card-hover";

/**
 * Add to cardSurface for cards that are links or buttons: a 2px lift on hover and a
 * tactile press. Transform-only, so it stays on the compositor.
 */
export const cardInteractive =
  "cursor-pointer hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98] active:duration-150 focus-visible:shadow-focus focus-visible:outline-none";

/** Standard inner padding for outer cards. */
export const cardPadding = "p-5 sm:p-6";
