import * as React from "react"

import { cn } from "@/lib/utils"

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "h-9 w-full min-w-0 rounded-control border-0 bg-input-surface px-3 py-1 text-base text-foreground shadow-none transition-[background-color,box-shadow] duration-150 outline-none selection:bg-brand selection:text-brand-foreground file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground hover:bg-muted disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
        "focus-visible:ring-2 focus-visible:ring-ring",
        "aria-invalid:ring-2 aria-invalid:ring-destructive/70 dark:aria-invalid:ring-destructive/80",
        className
      )}
      {...props}
    />
  )
}

export { Input }
