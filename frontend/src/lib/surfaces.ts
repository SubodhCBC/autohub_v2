/**
 * Global outer-card surface — every card, panel and table card uses this so the
 * product has one consistent look: white, rounded-2xl, a slate-200 hairline and a
 * soft wide shadow (--shadow-card). On hover every card lifts 4px, the shadow
 * deepens (--shadow-card-hover), the border warms to Autohub red and a faint red
 * glow follows the pointer (.card-surface in globals.css, fed by <PointerSpotlight>).
 *
 * No padding here: cards with edge-to-edge headers, dividers and tables lay out
 * their own insides. Padded cards add `cardPadding`.
 */
export const cardSurface =
  "card-surface relative overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-card transition-[box-shadow,border-color,translate,scale,--spot-o] duration-300 ease-spring hover:-translate-y-1 hover:border-brand-500/60 hover:shadow-card-hover";

/**
 * Add to cardSurface for cards that are links or buttons: pointer cursor, a tactile
 * press and a focus ring (the hover lift is already on every card).
 */
export const cardInteractive =
  "cursor-pointer active:translate-y-0 active:scale-[0.98] active:duration-150 focus-visible:shadow-focus focus-visible:outline-none";

/** Standard inner padding for padded cards. */
export const cardPadding = "p-3 lg:p-4";
