import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  LabelHTMLAttributes,
  ReactNode,
  Ref,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from "react";
import { ChevronDown, LoaderCircle } from "lucide-react";
import { cn } from "@/lib/cn";

/* --------------------------------------------------------------------------
   Button
   -------------------------------------------------------------------------- */

const buttonVariants = {
  /** Filled — Autohub deep crimson. */
  primary:
    "bg-brand-800 text-white shadow-sm shadow-brand-800/20 hover:bg-brand-700 hover:shadow-[0_6px_16px_-6px_rgb(159_28_19/0.45)] active:bg-brand-900 active:shadow-sm focus-visible:shadow-focus",
  /** White surface — same border and elevation as cards. */
  secondary:
    "border border-slate-200 bg-white text-ink-900 shadow-[0_1px_2px_rgb(16_24_40/0.05)] hover:border-slate-300 hover:bg-slate-50/60 hover:shadow-[0_2px_8px_-2px_rgb(16_24_40/0.10)] focus-visible:shadow-focus",
  ghost: "text-ink-700 hover:bg-slate-100 hover:text-ink-900 focus-visible:shadow-focus",
  soft: "bg-brand-50 text-brand-700 hover:bg-brand-100 focus-visible:shadow-focus",
  success:
    "bg-sage-600 text-white shadow-sm shadow-sage-700/20 hover:bg-sage-700 hover:shadow-[0_6px_16px_-6px_rgb(2_122_72/0.4)] active:shadow-sm focus-visible:shadow-[0_0_0_4px_rgb(65_103_79/0.18)]",
  danger:
    "bg-red-600 text-white shadow-sm shadow-red-700/20 hover:bg-red-700 hover:shadow-[0_6px_16px_-6px_rgb(185_28_28/0.4)] active:shadow-sm focus-visible:shadow-[0_0_0_4px_rgb(220_38_38/0.18)]",
} as const;

const buttonSizes = {
  sm: "h-8 gap-1.5 px-3 text-xs [&_svg]:size-3.5",
  md: "h-9 gap-2 px-4 text-xs [&_svg]:size-4",
  lg: "h-11 gap-2 px-5 text-sm [&_svg]:size-[18px]",
} as const;

export type ButtonVariant = keyof typeof buttonVariants;
export type ButtonSize = keyof typeof buttonSizes;

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
  fullWidth?: boolean;
  ref?: Ref<HTMLButtonElement>;
};

export function buttonClasses(variant: ButtonVariant = "primary", size: ButtonSize = "md", className?: string) {
  return cn(
    "inline-flex shrink-0 cursor-pointer items-center justify-center rounded-xl font-bold whitespace-nowrap select-none",
    // Transform/colour/shadow only — 200ms, with a tactile 0.98 press that snaps in 150ms.
    "transition-[color,background-color,border-color,box-shadow,translate,scale,opacity] duration-200 ease-spring active:scale-[0.98] active:duration-150",
    "disabled:pointer-events-none disabled:opacity-50",
    buttonVariants[variant],
    buttonSizes[size],
    className,
  );
}

export function Button({
  variant = "primary",
  size = "md",
  loading,
  leftIcon,
  rightIcon,
  fullWidth,
  disabled,
  className,
  children,
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClasses(variant, size, cn(fullWidth && "w-full", className))}
      {...props}
    >
      {loading ? <LoaderCircle className="animate-spin" aria-hidden /> : leftIcon}
      {children}
      {!loading && rightIcon}
    </button>
  );
}

type IconButtonProps = Omit<ButtonProps, "leftIcon" | "rightIcon" | "children"> & {
  icon: ReactNode;
  /** Accessible label — required because the button has no visible text. */
  label: string;
};

export function IconButton({ icon, label, variant = "ghost", size = "md", className, ...props }: IconButtonProps) {
  const square = { sm: "size-8 px-0", md: "size-9 px-0", lg: "size-11 px-0" }[size];
  return (
    <Button variant={variant} size={size} aria-label={label} title={label} className={cn(square, className)} {...props}>
      {icon}
    </Button>
  );
}

/* --------------------------------------------------------------------------
   Field primitives
   -------------------------------------------------------------------------- */

const controlBase = cn(
  "w-full rounded-control border border-line-strong bg-surface text-sm text-ink-900 placeholder:text-slate-400",
  "transition-[border-color,box-shadow] duration-200",
  "hover:border-ink-300 focus:border-brand-500 focus:shadow-focus focus:outline-none",
  "disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500",
  "aria-[invalid=true]:border-red-400 aria-[invalid=true]:focus:shadow-[0_0_0_4px_rgb(220_38_38/0.12)]",
);

type LabelProps = LabelHTMLAttributes<HTMLLabelElement> & { required?: boolean };

export function Label({ required, className, children, ...props }: LabelProps) {
  return (
    <label className={cn("text-label mb-1.5 inline-flex items-center gap-1", className)} {...props}>
      {children}
      {required && (
        <span className="text-brand-600" aria-hidden>
          *
        </span>
      )}
    </label>
  );
}

type FieldProps = {
  label?: ReactNode;
  htmlFor?: string;
  required?: boolean;
  hint?: ReactNode;
  error?: ReactNode;
  className?: string;
  children: ReactNode;
};

/** Label + control + hint/error, with consistent spacing. */
export function Field({ label, htmlFor, required, hint, error, className, children }: FieldProps) {
  return (
    <div className={cn("flex flex-col", className)}>
      {label && (
        <Label htmlFor={htmlFor} required={required}>
          {label}
        </Label>
      )}
      {children}
      {error ? (
        <p className="mt-1.5 text-xs font-medium text-red-600" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-caption mt-1.5">{hint}</p>
      ) : null}
    </div>
  );
}

type InputProps = InputHTMLAttributes<HTMLInputElement> & {
  leftIcon?: ReactNode;
  rightSlot?: ReactNode;
  invalid?: boolean;
  ref?: Ref<HTMLInputElement>;
};

export function Input({ leftIcon, rightSlot, invalid, className, ...props }: InputProps) {
  return (
    <div className="relative">
      {leftIcon && (
        <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-slate-400 [&_svg]:size-4">
          {leftIcon}
        </span>
      )}
      <input
        aria-invalid={invalid || undefined}
        className={cn(controlBase, "h-11 px-3.5", leftIcon && "pl-9", rightSlot && "pr-10", className)}
        {...props}
      />
      {rightSlot && <span className="absolute inset-y-0 right-2 flex items-center">{rightSlot}</span>}
    </div>
  );
}

type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  invalid?: boolean;
  ref?: Ref<HTMLTextAreaElement>;
};

export function Textarea({ invalid, className, rows = 4, ...props }: TextareaProps) {
  return (
    <textarea
      rows={rows}
      aria-invalid={invalid || undefined}
      className={cn(controlBase, "scrollbar-thin resize-y px-3 py-2.5 leading-relaxed", className)}
      {...props}
    />
  );
}

export type SelectOption = { label: string; value: string; disabled?: boolean };

type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & {
  options: SelectOption[];
  placeholder?: string;
  invalid?: boolean;
  ref?: Ref<HTMLSelectElement>;
};

export function Select({ options, placeholder, invalid, className, ...props }: SelectProps) {
  return (
    <div className="relative">
      <select
        aria-invalid={invalid || undefined}
        className={cn(controlBase, "h-11 appearance-none pr-9 pl-3.5", className)}
        {...props}
      >
        {placeholder && (
          <option value="" disabled>
            {placeholder}
          </option>
        )}
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown
        className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-slate-400"
        aria-hidden
      />
    </div>
  );
}

type CheckboxProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & {
  label: ReactNode;
  description?: ReactNode;
};

export function Checkbox({ label, description, className, id, ...props }: CheckboxProps) {
  return (
    <label htmlFor={id} className={cn("flex cursor-pointer items-start gap-3", className)}>
      <input
        id={id}
        type="checkbox"
        className="mt-0.5 size-4 shrink-0 cursor-pointer rounded border-line-strong accent-brand-600"
        {...props}
      />
      <span>
        <span className="block text-sm font-medium text-ink-900">{label}</span>
        {description && <span className="text-caption mt-0.5 block">{description}</span>}
      </span>
    </label>
  );
}

/* --------------------------------------------------------------------------
   Form section — titled group of fields in a responsive grid
   -------------------------------------------------------------------------- */

type FormSectionProps = {
  title: ReactNode;
  description?: ReactNode;
  columns?: 1 | 2 | 3;
  className?: string;
  children: ReactNode;
};

export function FormSection({ title, description, columns = 2, className, children }: FormSectionProps) {
  const grid = { 1: "grid-cols-1", 2: "grid-cols-1 sm:grid-cols-2", 3: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3" }[columns];
  return (
    <section className={cn("border-b border-line pb-6 last:border-b-0 last:pb-0", className)}>
      <div className="mb-4">
        <h4 className="text-overline text-ink-800">{title}</h4>
        {description && <p className="text-caption mt-1">{description}</p>}
      </div>
      <div className={cn("grid gap-4", grid)}>{children}</div>
    </section>
  );
}
