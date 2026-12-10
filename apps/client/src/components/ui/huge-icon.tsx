import * as React from "react";
import {
  HugeiconsIcon,
  type HugeiconsIconProps,
  type IconSvgElement,
} from "@hugeicons/react";

export const DEFAULT_HUGE_ICON_STROKE_WIDTH = 1.75;

export type HugeIconData = IconSvgElement;

export interface HugeIconProps extends Omit<HugeiconsIconProps, "icon"> {
  icon: IconSvgElement;
}

/**
 * Thin wrapper around `@hugeicons/react` that standardizes stroke width across
 * the app while preserving Tailwind sizing (`size-*`, `w-* h-*`, `[&_svg]:size-*`)
 * and full tree-shaking via named imports from `@hugeicons/core-free-icons`.
 */
export const HugeIcon = React.forwardRef<SVGSVGElement, HugeIconProps>(
  function HugeIcon(
    {
      icon,
      size = 24,
      strokeWidth = DEFAULT_HUGE_ICON_STROKE_WIDTH,
      color = "currentColor",
      ...props
    },
    ref,
  ) {
    return (
      <HugeiconsIcon
        ref={ref}
        icon={icon}
        size={size}
        strokeWidth={strokeWidth}
        color={color}
        {...props}
      />
    );
  },
);
HugeIcon.displayName = "HugeIcon";

export type { IconSvgElement };
