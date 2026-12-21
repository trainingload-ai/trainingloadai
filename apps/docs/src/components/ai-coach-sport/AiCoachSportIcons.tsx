import { useId } from "react";
import type { AiCoachPlatformId } from "@/lib/ai-coach-pages";
import { cn } from "@/lib/utils";

/**
 * Uniform 24px official brand color SVG icons for the running and cycling
 * specialist platform sync strips. Geometry matches McpBrandIcons.tsx and
 * EnduranceHubBrandIcons.tsx.
 */
export function AiCoachPlatformIcon({
  id,
  className,
}: {
  id: AiCoachPlatformId;
  className?: string;
}) {
  const uid = useId();
  const baseClass = cn(
    "inline-flex size-6 shrink-0 items-center justify-center rounded-[6px]",
    className,
  );

  switch (id) {
    case "garmin":
      return (
        <span className={cn(baseClass, "bg-[#007CC3]/12 dark:bg-[#007CC3]/18")}>
          <svg viewBox="0 0 24 24" className="size-4" aria-hidden="true">
            <path
              d="M19.86 19.65H4.14c-.57 0-1.08-.28-1.36-.78s-.28-1.06 0-1.56L10.64 3.7c.28-.5.79-.78 1.36-.78s1.08.28 1.36.78l7.86 13.61c.28.5.28 1.06 0 1.56s-.79.78-1.36.78Z"
              className="fill-[#007CC3] dark:fill-[#1898E0]"
            />
          </svg>
        </span>
      );

    case "wahoo":
      return (
        <span
          className={cn(
            baseClass,
            "bg-[#0284C7]/12 dark:bg-[#0EA5E9]/18",
          )}
        >
          <svg viewBox="0 22 82 46" className="size-4" aria-hidden="true">
            <path
              d="M26.3106 46.6057L36.5976 24.8261H45.2064L55.4935 46.6057L65.7805 24.8261H81.804L60.4393 65.0099H51.0317L40.9061 43.0032L30.7804 65.0099H21.3728L0 24.8261H16.1042L26.3106 46.6057Z"
              className="fill-[#0284C7] dark:fill-[#38BDF8]"
            />
          </svg>
        </span>
      );

    case "strava":
      return (
        <span className={cn(baseClass, "bg-[#FC4C02]/12 dark:bg-[#FC4C02]/18")}>
          <svg viewBox="0 0 24 24" className="size-4" aria-hidden="true">
            <path
              d="M10.463 8.229l2.836 5.598h4.172L10.463 0l-7 13.828h4.169Z"
              fill="#FC4C02"
            />
            <path
              d="M15.387 17.944l-2.089-4.116h-3.065L15.387 24l5.15-10.172h-3.066Z"
              fill="#FC4C02"
              fillOpacity="0.62"
            />
          </svg>
        </span>
      );

    case "appleHealth": {
      const gradId = `${uid}-apple-health`;
      return (
        <span
          className={cn(
            baseClass,
            "overflow-hidden bg-[#FF2D55]/10 dark:bg-[#FF2D55]/18",
          )}
        >
          <svg viewBox="62 14 114 102" className="size-4" aria-hidden="true">
            <defs>
              <linearGradient
                id={gradId}
                x1="84"
                y1="22"
                x2="152"
                y2="104"
                gradientUnits="userSpaceOnUse"
              >
                <stop offset="0%" stopColor="#FF6B8B" />
                <stop offset="100%" stopColor="#FF2D55" />
              </linearGradient>
            </defs>
            <path
              d="M119 42C111.7 28.4 98 23.8 86.2 30.8C74.2 38 71.7 54.8 81 68.5C89.8 81.4 104.9 93.1 116.2 101.3C117.9 102.5 120.1 102.5 121.8 101.3C133.1 93.1 148.2 81.4 157 68.5C166.3 54.8 163.8 38 151.8 30.8C140 23.8 126.3 28.4 119 42Z"
              fill={`url(#${gradId})`}
            />
          </svg>
        </span>
      );
    }

    case "coros":
      return (
        <span className={cn(baseClass, "bg-[#EA2638]/12 dark:bg-[#EA2638]/18")}>
          <svg viewBox="0 0 24 24" className="size-4" aria-hidden="true">
            <path
              d="M12.80 2.13L5.87 6.13L5.87 14.00L6.80 14.40L7.47 9.07L7.87 7.87L13.60 4.53L19.73 7.07L19.60 5.87Z"
              fill="#EA2638"
            />
            <path
              d="M13.87 5.73L13.07 6.40L18.13 10.27L18.13 17.33L12.93 21.20L14.00 21.73L15.07 21.07L20.67 17.87L20.67 9.73Z"
              fill="#EA2638"
            />
            <path
              d="M4.13 8.13L4.80 14.53L5.33 15.07L10.93 18.27L16.93 15.73L17.07 16.80L15.60 17.60L10.13 20.67L3.33 16.80L3.20 8.80Z"
              fill="#EA2638"
            />
          </svg>
        </span>
      );

    case "intervals":
      return (
        <span className={cn(baseClass, "bg-[#DD0447]/12 dark:bg-[#DD0447]/20")}>
          <svg
            viewBox="0 0 163.28571 163.28572"
            className="size-[18px]"
            aria-hidden="true"
          >
            <circle cx="81.642855" cy="81.64286" r="81.64" fill="#dd0447" />
            <g
              transform="matrix(1.504571,0,0,1.504571,6.462733,5.414828)"
              fill="#ffffff"
            >
              <path d="M 98.569,57.02 77.278,54.093 69.022,17.449 69.01,17.389 C 68.621,15.678 67.296,14.25 65.473,13.817 62.921,13.212 60.361,14.79 59.756,17.342 L 48.048,66.696 37.007,32.288 36.992,32.24 c -0.437,-1.327 -1.514,-2.415 -2.965,-2.803 -2.286,-0.612 -4.636,0.746 -5.247,3.032 L 22.842,54.662 1.464,57.02 c -0.633,0.07 -1.156,0.57 -1.229,1.229 -0.084,0.763 0.466,1.449 1.229,1.534 l 24.618,2.715 c 1.702,0.189 3.342,-0.871 3.825,-2.573 l 0.123,-0.434 3.177,-11.179 11.488,35.134 c 0.433,1.292 1.5,2.371 2.918,2.735 2.224,0.571 4.491,-0.769 5.062,-2.993 l 0.007,-0.026 11.338,-44.156 4.502,20.453 0.132,0.603 c 0.465,2.084 2.459,3.497 4.611,3.201 l 25.302,-3.479 c 0.604,-0.083 1.104,-0.558 1.191,-1.191 0.108,-0.765 -0.426,-1.468 -1.189,-1.573 z" />
            </g>
          </svg>
        </span>
      );

    case "suunto":
      return (
        <span className={cn(baseClass, "bg-[#F03241]/12 dark:bg-[#F03241]/18")}>
          <svg viewBox="62 -3 25 20" className="size-4" aria-hidden="true">
            <path
              fill="#F03241"
              d="m74.46.115-9.51 13.58a.27.27 0 0 0 .222.425H84.19a.27.27 0 0 0 .222-.425L74.9.115a.27.27 0 0 0-.442 0"
            />
          </svg>
        </span>
      );

    case "polar":
      return (
        <span className={cn(baseClass, "bg-[#E51D34]/12 dark:bg-[#E51D34]/18")}>
          <svg viewBox="25 0 22 20" className="size-4" aria-hidden="true">
            <path
              fillRule="evenodd"
              clipRule="evenodd"
              d="M46.2037 8.61572C46.6717 14.5653 41.7636 19.8109 35.818 19.9947C29.5343 20.1879 24.9865 14.7307 26.2286 8.61572H46.2037Z"
              fill="#E51D34"
            />
            <path
              fillRule="evenodd"
              clipRule="evenodd"
              d="M45.5819 5.89684C44.1151 2.14499 40.4798 -0.100663 36.4964 0.00347032C32.5634 0.104738 28.9753 2.44229 27.1914 5.89684H45.5819Z"
              fill="#E51D34"
            />
          </svg>
        </span>
      );
  }
}
