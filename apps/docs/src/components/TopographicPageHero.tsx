import { Fragment, type ReactNode } from "react";
import { ToolIntroToggle } from "@/components/ToolIntroToggle";
import { cn } from "@/lib/utils";
import styles from "./TopographicPageHero.module.css";

const TOPOGRAPHIC_CONTOUR_PATHS = [
  "M-80 310 C 30 245, 85 138, 175 90 C 260 44, 330 78, 365 152 C 400 226, 345 322, 250 370",
  "M-100 278 C 5 208, 65 104, 165 54 C 265 4, 355 46, 398 134 C 440 222, 380 332, 275 390",
  "M-60 338 C 52 280, 108 178, 188 132 C 258 92, 308 122, 332 180 C 355 238, 312 316, 225 356",
  "M-30 362 C 75 312, 134 218, 200 178 C 255 146, 286 168, 300 214 C 314 258, 276 314, 200 345",
  "M12 378 C 98 340, 158 258, 212 226 C 250 204, 266 220, 270 250 C 274 282, 244 318, 184 342",
  "M1070 382 C 1020 288, 1065 166, 1155 104 C 1245 42, 1365 66, 1490 144",
  "M1030 398 C 975 290, 1025 152, 1130 78 C 1235 4, 1375 32, 1515 120",
  "M1112 368 C 1068 286, 1106 186, 1184 134 C 1262 84, 1365 104, 1475 174",
  "M1156 356 C 1118 288, 1148 210, 1212 168 C 1276 126, 1362 142, 1456 202",
  "M1204 346 C 1172 294, 1196 234, 1244 202 C 1292 170, 1358 184, 1435 232",
] as const;

const CJK_CHAR_RE = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/;
const CJK_CLAUSE_SPLIT_RE = /(?<=[：，、；｜])|(?=（[^）]*）$)/u;

/**
 * Split multi-clause CJK headings at natural punctuation boundaries so
 * `text-wrap: balance` prefers breaking between clauses rather than mid-word.
 * Returns `null` when no clause wrapping is needed, leaving short headings and
 * non-CJK copy as plain text.
 */
export function splitCjkTitleClauses(title: string): string[] | null {
  if (!CJK_CHAR_RE.test(title)) return null;
  const clauses = title.split(CJK_CLAUSE_SPLIT_RE).filter((part) => part.length > 0);
  return clauses.length > 1 ? clauses : null;
}

function renderHeroTitle(title: ReactNode): ReactNode {
  if (typeof title !== "string") return title;
  const clauses = splitCjkTitleClauses(title);
  if (clauses) {
    return clauses.map((clause, index) => (
      <Fragment key={`${index}-${clause}`}>
        {index > 0 ? <wbr /> : null}
        <span className={styles.titleClause}>{clause}</span>
      </Fragment>
    ));
  }
  if (title.includes("—") && !title.includes(" — ")) {
    const parts = title.split(/(?<=—)/u);
    return parts.map((part, index) => (
      <Fragment key={`${index}-${part}`}>
        {index > 0 ? <wbr /> : null}
        {part}
      </Fragment>
    ));
  }
  return title;
}

export type TopographicPageHeroProps = {
  badge?: ReactNode;
  breadcrumb?: ReactNode;
  title: ReactNode;
  subtitle: ReactNode;
  expandLabel?: string;
  collapseLabel?: string;
  /** Break out of a horizontally padded parent container to span full viewport width. */
  bleed?: boolean;
  /** Optional page-specific footer slot (for example, a primary CTA or supported-devices note). */
  children?: ReactNode;
};

export function TopographicPageHero({
  badge,
  breadcrumb,
  title,
  subtitle,
  expandLabel,
  collapseLabel,
  bleed = false,
  children,
}: TopographicPageHeroProps) {
  return (
    <header
      className={cn(styles.banner, bleed && styles.bleed)}
      data-shared-hero="topographic"
    >
      <div aria-hidden="true" className={styles.atmosphere}>
        <div className={styles.glow} />
        <svg
          aria-hidden="true"
          focusable="false"
          viewBox="0 0 1440 420"
          preserveAspectRatio="xMidYMid slice"
          className={styles.contours}
        >
          <g fill="none" stroke="currentColor" strokeWidth="1.25">
            {TOPOGRAPHIC_CONTOUR_PATHS.map((d) => (
              <path key={d} d={d} />
            ))}
          </g>
        </svg>
      </div>

      <div className={styles.inner}>
        {breadcrumb ? (
          <div className={styles.breadcrumbWrap}>{breadcrumb}</div>
        ) : badge ? (
          <div className={styles.badge} data-hero-badge="true">
            <span aria-hidden="true" className={styles.badgeDot} />
            {badge}
          </div>
        ) : null}

        <h1 className={styles.title}>{renderHeroTitle(title)}</h1>

        <div className={styles.subtitleWrap}>
          <ToolIntroToggle
            align="center"
            className={styles.subtitle}
            expandLabel={expandLabel}
            collapseLabel={collapseLabel}
          >
            {subtitle}
          </ToolIntroToggle>
        </div>

        {children}
      </div>
    </header>
  );
}
