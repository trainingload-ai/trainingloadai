"use client";

import dayjs, { type Dayjs } from "dayjs";
import { useCallback, useMemo, useState } from "react";

export function useCalendarScrollPosition(
  initialDate: () => Dayjs,
  initialAnchor?: Dayjs,
) {
  const [currentMonth, setCurrentMonth] = useState(initialDate);
  const [visibleMonth, setVisibleMonth] = useState(() =>
    currentMonth.format("YYYY-MM"),
  );
  const [scrollAnchor, setScrollAnchor] = useState<Dayjs | null>(
    initialAnchor ?? null,
  );
  const [scrollRequest, setScrollRequest] = useState(0);
  const displayedMonth = useMemo(
    () => dayjs(`${visibleMonth}-01`),
    [visibleMonth],
  );
  const showMonth = useCallback((month: Dayjs) => {
    setVisibleMonth(month.format("YYYY-MM"));
  }, []);
  const resetScrollAnchor = useCallback(
    (date?: Dayjs) => {
      setScrollAnchor(date ?? null);
      setScrollRequest((request) => request + 1);
      if (date) showMonth(date);
    },
    [showMonth],
  );
  const syncScrollWeek = useCallback((week: string, month: string) => {
    setScrollAnchor(dayjs(week));
    const target = dayjs(`${month}-01`);
    setCurrentMonth((current) =>
      current.isSame(target, "month") ? current : target,
    );
  }, []);

  return {
    currentMonth,
    setCurrentMonth,
    displayedMonth,
    showMonth,
    resetScrollAnchor,
    scroll: {
      scrollAnchor,
      scrollRequest,
      onScrollWeek: syncScrollWeek,
      onVisibleMonth: setVisibleMonth,
    },
  };
}
