/** Labels follow the visible grid's weekday order. The anchor stays in UTC. */
export function calendarWeekdayLabels(locale: string, firstWeekday: number) {
  const format = new Intl.DateTimeFormat(locale, {
    weekday: "short",
    calendar: "gregory",
    timeZone: "UTC",
  });
  return Array.from({ length: 7 }, (_, index) =>
    format.format(new Date(Date.UTC(2024, 0, 7 + ((firstWeekday + index) % 7)))),
  );
}

export function calendarMonthDayLabel(date: string, locale: string) {
  return new Intl.DateTimeFormat(locale, {
    month: "numeric",
    day: "numeric",
    calendar: "gregory",
    timeZone: "UTC",
  }).format(new Date(`${date.slice(0, 10)}T00:00:00Z`));
}

const monthFirstDayFormatters = new Map<string, Intl.DateTimeFormat>();

function getMonthFirstDayFormatter(locale: string) {
  let formatter = monthFirstDayFormatters.get(locale);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, {
      month: "short",
      day: "numeric",
      calendar: "gregory",
      timeZone: "UTC",
    });
    monthFirstDayFormatters.set(locale, formatter);
  }
  return formatter;
}

/**
 * Formats the first day of a month with a concise localized month prefix
 * (e.g. "1月1日" in zh/zh-hant, "Jan 1" in en, "1 janv." in fr).
 */
export function calendarMonthFirstDayLabel(date: string, locale: string) {
  return getMonthFirstDayFormatter(locale).format(
    new Date(`${date.slice(0, 10)}T00:00:00Z`),
  );
}

export function calendarMonthYearLabel(date: string, locale: string) {
  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "numeric",
    calendar: "gregory",
    timeZone: "UTC",
  }).format(new Date(`${date.slice(0, 10)}T00:00:00Z`));
}
