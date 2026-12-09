import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const badgeVariants = cva(
  "inline-flex items-center justify-center rounded-badge px-2 py-1 text-caption font-medium w-fit whitespace-nowrap shrink-0 [&>svg]:size-3 gap-1 [&>svg]:pointer-events-none focus-visible:ring-ring focus-visible:ring-2 aria-invalid:ring-destructive/40 transition-[background-color,color,box-shadow] overflow-hidden",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground [a&]:hover:bg-primary/90",
        secondary:
          "bg-secondary text-secondary-foreground [a&]:hover:bg-muted",
        destructive:
          "bg-destructive-soft text-destructive [a&]:hover:bg-destructive-soft/80 focus-visible:ring-destructive/40",
        outline:
          "bg-muted text-foreground [a&]:hover:bg-secondary [a&]:hover:text-foreground",
        success:
          "bg-success-soft text-success [a&]:hover:bg-success-soft/80",
        warning:
          "bg-warning-soft text-warning [a&]:hover:bg-warning-soft/80",
        info:
          "bg-info-soft text-info [a&]:hover:bg-info-soft/80",
        load:
          "bg-load-soft text-load [a&]:hover:bg-load-soft/80",
        brand:
          "bg-brand-soft text-brand-text [a&]:hover:bg-brand-soft/80",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function Badge({
  className,
  variant,
  asChild = false,
  ...props
}: React.ComponentProps<"span"> &
  VariantProps<typeof badgeVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : "span"

  return (
    <Comp
      data-slot="badge"
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  )
}

export { Badge, badgeVariants }
