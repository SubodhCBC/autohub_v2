import { cardPadding, cardSurface } from "@/lib/surfaces";
import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/cn";

type CardProps = HTMLAttributes<HTMLDivElement> & {
  /** Lift the card on hover — use for clickable/linked cards. */
  interactive?: boolean;
  /** Remove inner padding (e.g. when the card wraps a table). */
  flush?: boolean;
};

export function Card({ interactive, flush, className, ...props }: CardProps) {
  return (
    <div
      className={cn(
        cardSurface,
        interactive && "cursor-pointer",
        !flush && cardPadding,
        className,
      )}
      {...props}
    />
  );
}

type CardHeaderProps = Omit<HTMLAttributes<HTMLDivElement>, "title"> & {
  title: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
};

export function CardHeader({ title, description, icon, action, className, ...props }: CardHeaderProps) {
  return (
    <div className={cn("flex items-start justify-between gap-4", className)} {...props}>
      <div className="flex min-w-0 items-start gap-3">
        {icon && (
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600 [&_svg]:size-[18px]">
            {icon}
          </span>
        )}
        <div className="min-w-0">
          <h3 className="text-section-title truncate">{title}</h3>
          {description && <p className="text-caption mt-0.5">{description}</p>}
        </div>
      </div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </div>
  );
}

export function CardBody({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("mt-5", className)} {...props} />;
}

export function CardFooter({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("mt-5 flex items-center justify-end gap-2 border-t border-line pt-4", className)}
      {...props}
    />
  );
}
