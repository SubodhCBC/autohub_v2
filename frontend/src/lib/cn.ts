import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/**
 * tailwind-merge needs to know our custom typography utilities are font sizes,
 * otherwise it treats e.g. `text-label` as a colour and drops `text-ink-700`.
 */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [
        {
          text: ["page-title", "section-title", "form-section", "label", "caption", "badge", "overline", "figure"],
        },
      ],
      shadow: [{ shadow: ["card", "card-hover", "modal", "focus"] }],
    },
  },
});

/** Merge conditional class names and resolve Tailwind conflicts. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
