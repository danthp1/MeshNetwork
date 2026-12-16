import * as React from "react";
import { ScrollArea as Primitive } from "radix-ui";
import { cn } from "cn";
function ScrollBar({
    className,
    orientation = "vertical",
    ...props
}: React.ComponentProps<typeof Primitive.ScrollAreaScrollbar>) {
    return (
        <Primitive.ScrollAreaScrollbar
            data-slot="scroll-area-scrollbar"
            orientation={orientation}
            className={cn(
                "flex touch-none select-none p-px",
                orientation === "vertical"
                    ? "h-full w-2.5 border-l border-l-transparent"
                    : "h-2.5 flex-col border-t border-t-transparent",
                className,
            )}
            {...props}
        >
            <Primitive.ScrollAreaThumb className="relative flex-1 rounded-full bg-border" />
        </Primitive.ScrollAreaScrollbar>
    );
}
function ScrollArea({
    className,
    children,
    ...props
}: React.ComponentProps<typeof Primitive.Root>) {
    return (
        <Primitive.Root
            data-slot="scroll-area"
            className={cn("relative", className)}
            {...props}
        >
            <Primitive.Viewport
                data-slot="scroll-area-viewport"
                className="size-full rounded-[inherit] outline-none"
            >
                {children}
            </Primitive.Viewport>
            <ScrollBar />
            <Primitive.Corner />
        </Primitive.Root>
    );
}
export { ScrollArea, ScrollBar };
