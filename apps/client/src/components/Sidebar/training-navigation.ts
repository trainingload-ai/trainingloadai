import { CalendarDays, House, ListChecks } from "lucide-react";

export const TRAINING_LINKS = [
  { key: "home", href: "/", Icon: House },
  { key: "calendar", href: "/calendar", Icon: CalendarDays },
  { key: "activities", href: "/activities", Icon: ListChecks },
] as const;

export function getTrainingSection(route: string) {
  return TRAINING_LINKS.find(({ href }) =>
    href.slice(1) === (route === "plans" ? "calendar" : route),
  )?.key;
}
