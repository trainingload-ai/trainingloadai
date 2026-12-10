import {
  Activity01Icon,
  Calendar03Icon,
  Home09Icon,
} from "@hugeicons/core-free-icons";

export const TRAINING_LINKS = [
  { key: "home", href: "/", icon: Home09Icon },
  { key: "calendar", href: "/calendar", icon: Calendar03Icon },
  { key: "activities", href: "/activities", icon: Activity01Icon },
] as const;

export function getTrainingSection(route: string) {
  return TRAINING_LINKS.find(({ href }) =>
    href.slice(1) === (route === "plans" ? "calendar" : route),
  )?.key;
}
