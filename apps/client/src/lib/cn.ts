import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

const mergeTailwindClasses = extendTailwindMerge({
  extend: {
    theme: {
      text: [
        "caption",
        "body",
        "subheading",
        "title",
        "display",
        "metric",
        "mobile-micro",
        "mobile-unit",
        "mobile-caption",
        "mobile-control",
        "mobile-body",
        "mobile-subtitle",
        "mobile-headline",
        "mobile-title",
      ],
      shadow: ["card", "popover"],
      radius: [
        "micro",
        "compact",
        "control",
        "control-lg",
        "card",
        "popover",
        "surface",
        "overlay",
        "feature",
        "badge",
      ],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return mergeTailwindClasses(clsx(inputs));
}
