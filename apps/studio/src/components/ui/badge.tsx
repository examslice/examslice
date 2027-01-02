import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors whitespace-nowrap",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary text-primary-foreground",
        secondary: "border-transparent bg-secondary text-secondary-foreground",
        outline: "border-border bg-background text-foreground",
        muted: "border-border/80 bg-muted/70 text-muted-foreground",
        blue: "border-blue-200/80 bg-blue-50 text-blue-700",
        violet: "border-violet-200/80 bg-violet-50 text-violet-700",
        teal: "border-teal-200/80 bg-teal-50 text-teal-700",
        rose: "border-rose-200/80 bg-rose-50 text-rose-700",
        amber: "border-amber-200/80 bg-amber-50 text-amber-700",
        emerald: "border-emerald-200/80 bg-emerald-50 text-emerald-700",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
