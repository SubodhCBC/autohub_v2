/**
 * Global outer-card surface — every card, panel and table card uses this so the
 * product has one consistent elevation and hover behaviour: a hairline ring,
 * a soft layered shadow and a faint top highlight, deepening slightly on hover.
 */
export const cardSurface =
  "relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgb(16_24_40/0.04),0_4px_16px_-6px_rgb(16_24_40/0.06)] ring-1 ring-white/60 ring-inset transition-[box-shadow,border-color] duration-300 hover:border-slate-300/80 hover:shadow-[0_1px_2px_rgb(16_24_40/0.05),0_12px_32px_-12px_rgb(16_24_40/0.14)]";

/** Standard inner padding for outer cards. */
export const cardPadding = "p-5 sm:p-6";
