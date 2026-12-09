import dayjs, { type Dayjs } from "dayjs";
import isoWeek from "dayjs/plugin/isoWeek";

dayjs.extend(isoWeek);

export function calendarWeekLabel(date: string | Dayjs): string {
  return `W${String(dayjs(date).isoWeek()).padStart(2, "0")}`;
}
