import * as React from "react"
import { cn } from "@/lib/utils"
import { Toggle as TogglePrimitive } from "radix-ui"

function Toggle({ className, ...props }: React.ComponentProps<typeof TogglePrimitive.Root>) {
  return <TogglePrimitive.Root data-slot="toggle" className={cn("animate-ui-state inline-flex h-11 min-w-11 items-center justify-center rounded-[8px] bg-transparent p-2 text-ink transition-[color,background-color,transform] duration-120 hover:bg-paper hover:text-ink aria-checked:bg-accent aria-checked:text-on-accent aria-pressed:bg-accent aria-pressed:text-on-accent data-[state=on]:bg-accent data-[state=on]:text-on-accent active:-translate-y-px disabled:pointer-events-none disabled:opacity-40 [&_svg]:pointer-events-none [&_svg]:size-5 [&_svg]:shrink-0", className)} {...props} />
}

export { Toggle }
