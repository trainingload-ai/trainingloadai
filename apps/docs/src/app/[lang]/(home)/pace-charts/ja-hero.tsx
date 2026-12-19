import type { ReactNode } from "react";
import Link from "next/link";
import styles from "./pace-charts.module.css";

export type JaBreadcrumbItem = {
  label: string;
  href?: string;
};

export function JaPaceChartHero({
  breadcrumbAriaLabel,
  breadcrumbs,
  title,
  subtitle,
  children,
}: {
  breadcrumbAriaLabel: string;
  breadcrumbs: readonly JaBreadcrumbItem[];
  title: string;
  subtitle: string;
  children?: ReactNode;
}) {
  return (
    <header className={styles.jaHeroBanner}>
      <div aria-hidden="true" className={styles.jaHeroAtmosphere}>
        <div className={styles.jaHeroGlow} />
        <svg
          viewBox="0 0 1440 420"
          preserveAspectRatio="xMidYMid slice"
          className={styles.jaHeroContours}
        >
          <g fill="none" stroke="currentColor" strokeWidth="1.25">
            <path d="M-80 310 C 30 245, 85 138, 175 90 C 260 44, 330 78, 365 152 C 400 226, 345 322, 250 370" />
            <path d="M-100 278 C 5 208, 65 104, 165 54 C 265 4, 355 46, 398 134 C 440 222, 380 332, 275 390" />
            <path d="M-60 338 C 52 280, 108 178, 188 132 C 258 92, 308 122, 332 180 C 355 238, 312 316, 225 356" />
            <path d="M-30 362 C 75 312, 134 218, 200 178 C 255 146, 286 168, 300 214 C 314 258, 276 314, 200 345" />
            <path d="M12 378 C 98 340, 158 258, 212 226 C 250 204, 266 220, 270 250 C 274 282, 244 318, 184 342" />
            <path d="M1070 382 C 1020 288, 1065 166, 1155 104 C 1245 42, 1365 66, 1490 144" />
            <path d="M1030 398 C 975 290, 1025 152, 1130 78 C 1235 4, 1375 32, 1515 120" />
            <path d="M1112 368 C 1068 286, 1106 186, 1184 134 C 1262 84, 1365 104, 1475 174" />
            <path d="M1156 356 C 1118 288, 1148 210, 1212 168 C 1276 126, 1362 142, 1456 202" />
            <path d="M1204 346 C 1172 294, 1196 234, 1244 202 C 1292 170, 1358 184, 1435 232" />
          </g>
        </svg>
      </div>

      <div className={styles.jaHeroInner}>
        <nav
          aria-label={breadcrumbAriaLabel}
          className={styles.jaHeroBreadcrumb}
        >
          {breadcrumbs.map((item, idx) => (
            <span key={item.label} className="inline-flex items-center gap-1.5">
              {idx > 0 ? <span aria-hidden="true">/</span> : null}
              {item.href ? (
                <Link href={item.href}>{item.label}</Link>
              ) : (
                <span aria-current="page">{item.label}</span>
              )}
            </span>
          ))}
        </nav>

        <h1 className={styles.jaHeroTitle}>{title}</h1>
        <p className={styles.jaHeroSubtitle}>{subtitle}</p>
        {children}
      </div>
    </header>
  );
}
