"use client";

import {
  Alert02Icon,
  CancelSquareIcon,
  CheckmarkCircle02Icon,
  InformationCircleIcon,
  Loading03Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTheme } from "next-themes";
import { Toaster as Sonner, ToasterProps } from "sonner";

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme();

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      className="toaster group"
      icons={{
        success: <HugeIcon icon={CheckmarkCircle02Icon} className="size-4" />,
        info: <HugeIcon icon={InformationCircleIcon} className="size-4" />,
        warning: <HugeIcon icon={Alert02Icon} className="size-4" />,
        error: <HugeIcon icon={CancelSquareIcon} className="size-4" />,
        loading: <HugeIcon icon={Loading03Icon} className="size-4 animate-spin" />,
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "transparent",
          "--border-radius": "var(--radius-popover)",
        } as React.CSSProperties
      }
      {...props}
    />
  );
};

export { Toaster };
