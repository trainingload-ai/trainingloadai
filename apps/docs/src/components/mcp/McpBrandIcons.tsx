"use client";

import { useId } from "react";
import { FeaturesPlatformBrandIcon } from "@/components/features/FeaturesBrandIcons";
import type {
  McpClientId,
  McpDiagramClientId,
  McpDiagramSourceId,
} from "@/lib/mcp-landing";
import { cn } from "@/lib/utils";

/**
 * Verified official brand vector icons for the `/features/mcp` Hub-and-Spoke
 * convergence diagram and 10-client configurator tabs.
 *
 * Asset provenance:
 * - Garmin, Strava, Claude, Cursor, MCP: `@icons-pack/react-simple-icons` (v13.13.0)
 * - Intervals.icu, Polar, Suunto: `apps/docs/src/app/[lang]/(home)/_components/HomeIntegrationLogos.tsx`
 * - Apple Health: `apps/client/public/logo/providers/apple-health.svg`
 * - COROS: 3-blade hexagonal vector extracted from `apps/client/public/logo/providers/coros.png`
 * - Gemini, Grok, Codex, ChatGPT (OpenAI), DeepSeek (DSH), WorkBuddy, OpenCode:
 *   `@lobehub/icons-static-svg` (v1.107.0)
 * - VS Code: official Visual Studio Code 24x24 ribbon path
 */

export function McpSourceBrandIcon({
  id,
  glyphOnly = false,
  className,
}: {
  id: McpDiagramSourceId;
  glyphOnly?: boolean;
  className?: string;
}) {
  const uid = useId();
  const baseClass = cn(
    glyphOnly
      ? "contents"
      : "inline-flex size-[26px] shrink-0 items-center justify-center rounded-[7px]",
    className,
  );

  switch (id) {
    case "wahoo":
      return <FeaturesPlatformBrandIcon id={id} className={baseClass} />;
    case "garmin":
      return (
        <span className={cn(baseClass, "bg-[#007CC3]/12 dark:bg-[#007CC3]/18")}>
          {/* Official Garmin equilateral rounded-corner delta proportions (SiGarmin) */}
          <svg viewBox="0 0 24 24" className="size-4" aria-hidden="true">
            <path
              d="M19.86 19.65H4.14c-.57 0-1.08-.28-1.36-.78s-.28-1.06 0-1.56L10.64 3.7c.28-.5.79-.78 1.36-.78s1.08.28 1.36.78l7.86 13.61c.28.5.28 1.06 0 1.56s-.79.78-1.36.78Z"
              className="fill-[#007CC3] dark:fill-[#1898E0]"
            />
          </svg>
        </span>
      );

    case "coros":
      return (
        <span
          className={cn(
            baseClass,
            "bg-[#141518] ring-1 ring-inset ring-black/10 dark:ring-white/12",
          )}
        >
          {/* Official COROS 3-blade interlocking hexagonal mark (from apps/client/public/logo/providers/coros.png) */}
          <svg viewBox="0 0 24 24" className="size-[18px]" aria-hidden="true">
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

    case "strava":
      return (
        <span className={cn(baseClass, "bg-[#FC4C02]/12 dark:bg-[#FC4C02]/18")}>
          {/* Official Strava double-chevron mark (SiStrava) */}
          <svg viewBox="0 0 24 24" className="size-[17px]" aria-hidden="true">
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

    case "intervals":
      return (
        <span className={baseClass}>
          {/* Official Intervals.icu round ECG badge (from apps/docs/public/logo/intervals-logo-round.svg) */}
          <svg
            viewBox="0 0 163.28571 163.28572"
            className="size-[22px]"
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

    case "appleHealth": {
      const gradId = `${uid}-apple-health`;
      return (
        <span
          className={cn(
            baseClass,
            "overflow-hidden ring-1 ring-inset ring-black/10 dark:ring-white/15",
          )}
          style={{ backgroundColor: "var(--mcp-apple-health-surface, #fff)" }}
        >
          {/* Official Apple Health rounded squircle with top-right heart (from apps/client/public/logo/providers/apple-health.svg) */}
          <svg
            viewBox={glyphOnly ? "65 11 108 108" : "0 0 180 180"}
            className="size-full"
            aria-hidden="true"
          >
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

    case "polar":
      return (
        <span className={cn(baseClass, "bg-[#E51D34]/12 dark:bg-[#E51D34]/18")}>
          {/* Official Polar crimson split-circle O emblem (from apps/docs/public/logo/polar-logo.svg) */}
          <svg
            viewBox="25 0 22 20"
            className="size-[18px]"
            aria-hidden="true"
          >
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

    case "suunto":
      return (
        <span
          className={cn(
            baseClass,
            "bg-[#1E2022] ring-1 ring-inset ring-black/10 dark:ring-white/12",
          )}
        >
          {/* Official Suunto red upward arrow/triangle inside dark app squircle (from suunto.svg & suunto.png) */}
          <svg viewBox="62 -3 25 20" className="size-4" aria-hidden="true">
            <path
              fill="#F03241"
              d="m74.46.115-9.51 13.58a.27.27 0 0 0 .222.425H84.19a.27.27 0 0 0 .222-.425L74.9.115a.27.27 0 0 0-.442 0"
            />
          </svg>
        </span>
      );

    case "fitFiles":
      return (
        <span
          className={cn(
            baseClass,
            "bg-foreground/[0.06] text-foreground dark:bg-white/[0.08]",
          )}
        >
          <svg viewBox="0 0 24 24" className="size-4" aria-hidden="true">
            <path
              d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M14 2v6h6"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M8 15h2.2l1.3-3 1.7 4.4 1.3-2.4H16"
              fill="none"
              stroke="var(--brand-text)"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
      );
  }
}

export type McpAnyClientIconId = McpClientId | McpDiagramClientId;

/**
 * Bare official AI client vector glyph (usable inline inside compact tabs or
 * wrapped inside `McpClientBrandBadge` for the Hub-and-Spoke diagram pills).
 */
export function McpClientBrandGlyph({
  id,
  className = "size-4",
}: {
  id: McpAnyClientIconId;
  className?: string;
}) {
  const uid = useId();

  switch (id) {
    case "gemini": {
      const g0 = `${uid}-gemini-0`;
      const g1 = `${uid}-gemini-1`;
      const g2 = `${uid}-gemini-2`;
      const pathD =
        "M20.616 10.835a14.147 14.147 0 01-4.45-3.001 14.111 14.111 0 01-3.678-6.452.503.503 0 00-.975 0 14.134 14.134 0 01-3.679 6.452 14.155 14.155 0 01-4.45 3.001c-.65.28-1.318.505-2.002.678a.502.502 0 000 .975c.684.172 1.35.397 2.002.677a14.147 14.147 0 014.45 3.001 14.112 14.112 0 013.679 6.453.502.502 0 00.975 0c.172-.685.397-1.351.677-2.003a14.145 14.145 0 013.001-4.45 14.113 14.113 0 016.453-3.678.503.503 0 000-.975 13.245 13.245 0 01-2.003-.678z";
      return (
        <svg
          viewBox="0 0 24 24"
          className={cn("shrink-0", className)}
          aria-hidden="true"
        >
          <path d={pathD} fill="#3186FF" />
          <path d={pathD} fill={`url(#${g0})`} />
          <path d={pathD} fill={`url(#${g1})`} />
          <path d={pathD} fill={`url(#${g2})`} />
          <defs>
            <linearGradient
              id={g0}
              gradientUnits="userSpaceOnUse"
              x1="7"
              x2="11"
              y1="15.5"
              y2="12"
            >
              <stop stopColor="#08B962" />
              <stop offset="1" stopColor="#08B962" stopOpacity="0" />
            </linearGradient>
            <linearGradient
              id={g1}
              gradientUnits="userSpaceOnUse"
              x1="8"
              x2="11.5"
              y1="5.5"
              y2="11"
            >
              <stop stopColor="#F94543" />
              <stop offset="1" stopColor="#F94543" stopOpacity="0" />
            </linearGradient>
            <linearGradient
              id={g2}
              gradientUnits="userSpaceOnUse"
              x1="3.5"
              x2="17.5"
              y1="13.5"
              y2="12"
            >
              <stop stopColor="#FABC12" />
              <stop offset="0.46" stopColor="#FABC12" stopOpacity="0" />
            </linearGradient>
          </defs>
        </svg>
      );
    }

    case "grok":
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          fillRule="evenodd"
          className={cn("shrink-0", className)}
          aria-hidden="true"
        >
          <path d="M9.27 15.29l7.978-5.897c.391-.29.95-.177 1.137.272.98 2.369.542 5.215-1.41 7.169-1.951 1.954-4.667 2.382-7.149 1.406l-2.711 1.257c3.889 2.661 8.611 2.003 11.562-.953 2.341-2.344 3.066-5.539 2.388-8.42l.006.007c-.983-4.232.242-5.924 2.75-9.383.06-.082.12-.164.179-.248l-3.301 3.305v-.01L9.267 15.292M7.623 16.723c-2.792-2.67-2.31-6.801.071-9.184 1.761-1.763 4.647-2.483 7.166-1.425l2.705-1.25a7.808 7.808 0 00-1.829-1A8.975 8.975 0 005.984 5.83c-2.533 2.536-3.33 6.436-1.962 9.764 1.022 2.487-.653 4.246-2.34 6.022-.599.63-1.199 1.259-1.682 1.925l7.62-6.815" />
        </svg>
      );

    case "codex": {
      const gradId = `${uid}-codex`;
      return (
        <svg
          viewBox="0 0 24 24"
          fillRule="evenodd"
          className={cn("shrink-0", className)}
          aria-hidden="true"
        >
          <defs>
            <linearGradient
              id={gradId}
              gradientUnits="userSpaceOnUse"
              x1="12"
              x2="12"
              y1="0.5"
              y2="23.5"
            >
              <stop stopColor="#A59BFF" />
              <stop offset="0.5" stopColor="#6E92FF" />
              <stop offset="1" stopColor="#3941FF" />
            </linearGradient>
          </defs>
          <path
            clipRule="evenodd"
            fill={`url(#${gradId})`}
            d="M8.086.457a6.105 6.105 0 013.046-.415c1.333.153 2.521.72 3.564 1.7a.117.117 0 00.107.029c1.408-.346 2.762-.224 4.061.366l.063.03.154.076c1.357.703 2.33 1.77 2.918 3.198.278.679.418 1.388.421 2.126a5.655 5.655 0 01-.18 1.631.167.167 0 00.04.155 5.982 5.982 0 011.578 2.891c.385 1.901-.01 3.615-1.183 5.14l-.182.22a6.063 6.063 0 01-2.934 1.851.162.162 0 00-.108.102c-.255.736-.511 1.364-.987 1.992-1.199 1.582-2.962 2.462-4.948 2.451-1.583-.008-2.986-.587-4.21-1.736a.145.145 0 00-.14-.032c-.518.167-1.04.191-1.604.185a5.924 5.924 0 01-2.595-.622 6.058 6.058 0 01-2.146-1.781c-.203-.269-.404-.522-.551-.821a7.74 7.74 0 01-.495-1.283 6.11 6.11 0 01-.017-3.064.166.166 0 00.008-.074.115.115 0 00-.037-.064 5.958 5.958 0 01-1.38-2.202 5.196 5.196 0 01-.333-1.589 6.915 6.915 0 01.188-2.132c.45-1.484 1.309-2.648 2.577-3.493.282-.188.55-.334.802-.438.286-.12.573-.22.861-.304a.129.129 0 00.087-.087A6.016 6.016 0 015.635 2.31C6.315 1.464 7.132.846 8.086.457zm-.804 7.85a.848.848 0 00-1.473.842l1.694 2.965-1.688 2.848a.849.849 0 001.46.864l1.94-3.272a.849.849 0 00.007-.854l-1.94-3.393zm5.446 6.24a.849.849 0 000 1.695h4.848a.849.849 0 000-1.696h-4.848z"
          />
        </svg>
      );
    }

    case "claude-code":
    case "claude":
      return (
        <svg
          viewBox="0 0 24 24"
          className={cn("shrink-0", className)}
          aria-hidden="true"
        >
          <path
            fill="#D97757"
            fillRule="nonzero"
            d="M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z"
          />
        </svg>
      );

    case "chatgpt":
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          fillRule="evenodd"
          className={cn("shrink-0", className)}
          aria-hidden="true"
        >
          <path d="M9.205 8.658v-2.26c0-.19.072-.333.238-.428l4.543-2.616c.619-.357 1.356-.523 2.117-.523 2.854 0 4.662 2.212 4.662 4.566 0 .167 0 .357-.024.547l-4.71-2.759a.797.797 0 00-.856 0l-5.97 3.473zm10.609 8.8V12.06c0-.333-.143-.57-.429-.737l-5.97-3.473 1.95-1.118a.433.433 0 01.476 0l4.543 2.617c1.309.76 2.189 2.378 2.189 3.948 0 1.808-1.07 3.473-2.76 4.163zM7.802 12.703l-1.95-1.142c-.167-.095-.239-.238-.239-.428V5.899c0-2.545 1.95-4.472 4.591-4.472 1 0 1.927.333 2.712.928L8.23 5.067c-.285.166-.428.404-.428.737v6.898zM12 15.128l-2.795-1.57v-3.33L12 8.658l2.795 1.57v3.33L12 15.128zm1.796 7.23c-1 0-1.927-.332-2.712-.927l4.686-2.712c.285-.166.428-.404.428-.737v-6.898l1.974 1.142c.167.095.238.238.238.428v5.233c0 2.545-1.974 4.472-4.614 4.472zm-5.637-5.303l-4.544-2.617c-1.308-.761-2.188-2.378-2.188-3.948A4.482 4.482 0 014.21 6.327v5.423c0 .333.143.571.428.738l5.947 3.449-1.95 1.118a.432.432 0 01-.476 0zm-.262 3.9c-2.688 0-4.662-2.021-4.662-4.519 0-.19.024-.38.047-.57l4.686 2.71c.286.167.571.167.856 0l5.97-3.448v2.26c0 .19-.07.333-.237.428l-4.543 2.616c-.619.357-1.356.523-2.117.523zm5.899 2.83a5.947 5.947 0 005.827-4.756C22.287 18.339 24 15.84 24 13.296c0-1.665-.713-3.282-1.998-4.448.119-.5.19-.999.19-1.498 0-3.401-2.759-5.947-5.946-5.947-.642 0-1.26.095-1.88.31A5.962 5.962 0 0010.205 0a5.947 5.947 0 00-5.827 4.757C1.713 5.447 0 7.945 0 10.49c0 1.666.713 3.283 1.998 4.448-.119.5-.19 1-.19 1.499 0 3.401 2.759 5.946 5.946 5.946.642 0 1.26-.095 1.88-.309a5.96 5.96 0 004.162 1.713z" />
        </svg>
      );

    case "dsh":
      return (
        <svg
          viewBox="0 0 24 24"
          className={cn("shrink-0", className)}
          aria-hidden="true"
        >
          <path
            fill="#4D6BFE"
            d="M23.748 4.482c-.254-.124-.364.113-.512.234-.051.039-.094.09-.137.136-.372.397-.806.657-1.373.626-.829-.046-1.537.214-2.163.848-.133-.782-.575-1.248-1.247-1.548-.352-.156-.708-.311-.955-.65-.172-.241-.219-.51-.305-.774-.055-.16-.11-.323-.293-.35-.2-.031-.278.136-.356.276-.313.572-.434 1.202-.422 1.84.027 1.436.633 2.58 1.838 3.393.137.093.172.187.129.323-.082.28-.18.552-.266.833-.055.179-.137.217-.329.14a5.526 5.526 0 01-1.736-1.18c-.857-.828-1.631-1.742-2.597-2.458a11.365 11.365 0 00-.689-.471c-.985-.957.13-1.743.388-1.836.27-.098.093-.432-.779-.428-.872.004-1.67.295-2.687.684a3.055 3.055 0 01-.465.137 9.597 9.597 0 00-2.883-.102c-1.885.21-3.39 1.102-4.497 2.623C.082 8.606-.231 10.684.152 12.85c.403 2.284 1.569 4.175 3.36 5.653 1.858 1.533 3.997 2.284 6.438 2.14 1.482-.085 3.133-.284 4.994-1.86.47.234.962.327 1.78.397.63.059 1.236-.03 1.705-.128.735-.156.684-.837.419-.961-2.155-1.004-1.682-.595-2.113-.926 1.096-1.296 2.746-2.642 3.392-7.003.05-.347.007-.565 0-.845-.004-.17.035-.237.23-.256a4.173 4.173 0 001.545-.475c1.396-.763 1.96-2.015 2.093-3.517.02-.23-.004-.467-.247-.588zM11.581 18c-2.089-1.642-3.102-2.183-3.52-2.16-.392.024-.321.471-.235.763.09.288.207.486.371.739.114.167.192.416-.113.603-.673.416-1.842-.14-1.897-.167-1.361-.802-2.5-1.86-3.301-3.307-.774-1.393-1.224-2.887-1.298-4.482-.02-.386.093-.522.477-.592a4.696 4.696 0 011.529-.039c2.132.312 3.946 1.265 5.468 2.774.868.86 1.525 1.887 2.202 2.891.72 1.066 1.494 2.082 2.48 2.914.348.292.625.514.891.677-.802.09-2.14.11-3.054-.614zm1-6.44a.306.306 0 01.415-.287.302.302 0 01.2.288.306.306 0 01-.31.307.303.303 0 01-.304-.308zm3.11 1.596c-.2.081-.399.151-.59.16a1.245 1.245 0 01-.798-.254c-.274-.23-.47-.358-.552-.758a1.73 1.73 0 01.016-.588c.07-.327-.008-.537-.239-.727-.187-.156-.426-.199-.688-.199a.559.559 0 01-.254-.078c-.11-.054-.2-.19-.114-.358.028-.054.16-.186.192-.21.356-.202.767-.136 1.146.016.352.144.618.408 1.001.782.391.451.462.576.685.914.176.265.336.537.445.848.067.195-.019.354-.25.452z"
          />
        </svg>
      );

    case "workbuddy": {
      const bgGradId = `${uid}-wb-bg`;
      const clipId = `${uid}-wb-clip`;
      return (
        <svg
          viewBox="0 0 24 24"
          className={cn("shrink-0", className)}
          aria-hidden="true"
        >
          <defs>
            <linearGradient
              id={bgGradId}
              gradientUnits="userSpaceOnUse"
              x1="12"
              x2="12"
              y1="0"
              y2="24"
            >
              <stop stopColor="#0EC8A9" />
              <stop offset="1" stopColor="#01C886" />
            </linearGradient>
            <clipPath id={clipId}>
              <rect width="24" height="24" rx="5.18" />
            </clipPath>
          </defs>
          <g clipPath={`url(#${clipId})`}>
            <rect width="24" height="24" fill={`url(#${bgGradId})`} />
            <path
              d="M18.777 1.647c.28-.02.536.114.972.51 1.018.926 2.437 2.828 3.318 4.452l.34.631.482.24.11.06v3.638a5.206 5.206 0 00-5.32-1.23c-.491.166-1.021.471-2.08 1.082l-6.09 3.516c-1.057.61-1.586.916-1.975 1.259a5.208 5.208 0 00-1.493 5.572c.165.49.471 1.02 1.082 2.08l.315.543h-3.26c-.685 0-1.34-.135-1.939-.377-.169-.956-.009-1.789.469-2.335.158-.18.164-.189.13-.493a11.846 11.846 0 01-.057-1.711l.02-.444-.667-1.18C2.1 15.622 1.445 14.078 1.192 12.9c-.133-.647-.125-.934.04-1.146.1-.128.427-.261.822-.334.994-.175 3.162-.017 5.575.41l.25.043.551-.487c.915-.81 1.522-1.264 2.641-1.962 1.167-.73 2.484-1.331 3.967-1.807l.476-.152.261-.688c.937-2.471 1.896-4.293 2.58-4.9.235-.21.25-.22.422-.23z"
              fill="#FFFFFF"
            />
            <path
              d="M12.139 18.2a1.203 1.203 0 011.642.44l1.296 2.243a1.204 1.204 0 01-2.083 1.203l-1.296-2.243a1.203 1.203 0 01.44-1.644zM18.629 14.452a1.203 1.203 0 011.642.44l1.295 2.244a1.203 1.203 0 11-2.083 1.203l-1.295-2.243a1.203 1.203 0 01.44-1.644z"
              fill="#FFFFFF"
            />
          </g>
        </svg>
      );
    }

    case "cursor":
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          className={cn("shrink-0", className)}
          aria-hidden="true"
        >
          <path d="M11.503.131 1.891 5.678a.84.84 0 0 0-.42.726v11.188c0 .3.162.575.42.724l9.609 5.55a1 1 0 0 0 .998 0l9.61-5.55a.84.84 0 0 0 .42-.724V6.404a.84.84 0 0 0-.42-.726L12.497.131a1.01 1.01 0 0 0-.996 0M2.657 6.338h18.55c.263 0 .43.287.297.515L12.23 22.918c-.062.107-.229.064-.229-.06V12.335a.59.59 0 0 0-.295-.51l-9.11-5.257c-.109-.063-.064-.23.061-.23" />
        </svg>
      );

    case "vscode":
      return (
        <svg
          viewBox="0 0 24 24"
          className={cn("shrink-0", className)}
          aria-hidden="true"
        >
          <path
            fill="#007ACC"
            d="M23.15 2.587L18.21.21a1.494 1.494 0 0 0-1.705.29l-9.46 8.63-4.12-3.128a.999.999 0 0 0-1.276.057L.327 7.261A1 1 0 0 0 .326 8.74L3.899 12 .326 15.26a1 1 0 0 0 .001 1.479L1.65 17.94a.999.999 0 0 0 1.276.057l4.12-3.128 9.46 8.63a1.492 1.492 0 0 0 1.704.29l4.942-2.377A1.5 1.5 0 0 0 24 20.06V3.939a1.5 1.5 0 0 0-.85-1.352zm-5.146 14.861L10.826 12l7.178-5.448v10.896z"
          />
        </svg>
      );

    case "opencode":
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          fillRule="evenodd"
          className={cn("shrink-0", className)}
          aria-hidden="true"
        >
          <path d="M16 6H8v12h8V6zm4 16H4V2h16v20z" />
        </svg>
      );

    case "anyMcp":
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          className={cn("shrink-0", className)}
          aria-hidden="true"
        >
          <path d="M13.85 0a4.16 4.16 0 0 0-2.95 1.217L1.456 10.66a.835.835 0 0 0 0 1.18.835.835 0 0 0 1.18 0l9.442-9.442a2.49 2.49 0 0 1 3.541 0 2.49 2.49 0 0 1 0 3.541L8.59 12.97l-.1.1a.835.835 0 0 0 0 1.18.835.835 0 0 0 1.18 0l.1-.098 7.03-7.034a2.49 2.49 0 0 1 3.542 0l.049.05a2.49 2.49 0 0 1 0 3.54l-8.54 8.54a1.96 1.96 0 0 0 0 2.755l1.753 1.753a.835.835 0 0 0 1.18 0 .835.835 0 0 0 0-1.18l-1.753-1.753a.266.266 0 0 1 0-.394l8.54-8.54a4.185 4.185 0 0 0 0-5.9l-.05-.05a4.16 4.16 0 0 0-2.95-1.218c-.2 0-.401.02-.6.048a4.17 4.17 0 0 0-1.17-3.552A4.16 4.16 0 0 0 13.85 0m0 3.333a.84.84 0 0 0-.59.245L6.275 10.56a4.186 4.186 0 0 0 0 5.902 4.186 4.186 0 0 0 5.902 0L19.16 9.48a.835.835 0 0 0 0-1.18.835.835 0 0 0-1.18 0l-6.985 6.984a2.49 2.49 0 0 1-3.54 0 2.49 2.49 0 0 1 0-3.54l6.983-6.985a.835.835 0 0 0 0-1.18.84.84 0 0 0-.59-.245" />
        </svg>
      );
  }
}

export function McpClientIconStrip({ overlap = false }: { overlap?: boolean }) {
  const clients = ["claude", "chatgpt", "gemini", "grok"] as const;
  const visible = overlap ? clients.slice(0, 3) : clients;
  return (
    <div
      aria-hidden="true"
      className={cn("flex shrink-0", overlap ? "-space-x-[5px]" : "gap-1")}
    >
      {visible.map((id) => (
        <McpClientBrandGlyph
          key={id}
          id={id}
          className={cn(
            "size-[22px] rounded-md bg-muted p-1 text-foreground",
            overlap && "ring-1 ring-(--panel) not-last:ps-0.5 not-last:pe-1.5",
          )}
        />
      ))}
    </div>
  );
}

/**
 * Balanced 26×26 rounded badge framing each official AI client brand mark
 * inside the Hub-and-Spoke diagram pills (works cleanly in light & dark mode).
 */
export function McpClientBrandBadge({
  id,
  className,
}: {
  id: McpDiagramClientId;
  className?: string;
}) {
  const baseClass = cn(
    "inline-flex size-[26px] shrink-0 items-center justify-center rounded-[7px]",
    className,
  );

  if (id === "workbuddy") {
    return (
      <span className={cn(baseClass, "overflow-hidden")}>
        <McpClientBrandGlyph id="workbuddy" className="size-full" />
      </span>
    );
  }

  const badgeTone: Record<Exclude<McpDiagramClientId, "workbuddy">, string> = {
    gemini: "bg-[#3186FF]/10 dark:bg-[#3186FF]/16",
    grok: "bg-foreground/[0.06] text-foreground dark:bg-white/[0.09]",
    codex: "bg-[#6E92FF]/12 dark:bg-[#6E92FF]/16",
    claude: "bg-[#D97757]/12 dark:bg-[#D97757]/18",
    "claude-code": "bg-[#D97757]/12 dark:bg-[#D97757]/18",
    cursor: "bg-foreground/[0.06] text-foreground dark:bg-white/[0.09]",
    chatgpt: "bg-foreground/[0.06] text-foreground dark:bg-white/[0.09]",
    dsh: "bg-[#4D6BFE]/12 dark:bg-[#4D6BFE]/18",
    anyMcp: "bg-brand-soft text-brand-text",
  };

  return (
    <span className={cn(baseClass, badgeTone[id])}>
      <McpClientBrandGlyph id={id} className="size-4" />
    </span>
  );
}
