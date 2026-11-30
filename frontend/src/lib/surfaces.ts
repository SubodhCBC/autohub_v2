/**
 * Global outer-card surface — every card, panel and table card uses this so the
 * product has one consistent elevation and hover behaviour.
 */
export const cardSurface =
  "relative overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_2px_12px_rgba(0,0,0,0.03)] transition-all duration-200 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-[0_6px_20px_rgba(0,0,0,0.06)] lg:rounded-2xl";

/** Standard inner padding for outer cards. */
export const cardPadding = "p-4 sm:p-5";
