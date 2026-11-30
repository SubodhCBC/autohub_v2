/* eslint-disable @next/next/no-img-element -- avatars may come from any origin */
import { cn } from "@/lib/cn";

const sizes = {
  xs: "size-6 text-[10px]",
  sm: "size-8 text-xs",
  md: "size-9 text-[13px]",
  lg: "size-11 text-sm",
  xl: "size-14 text-base",
} as const;

// Muted, corporate tones — deterministic per name so a person keeps their colour.
const palette = [
  "bg-brand-100 text-brand-800",
  "bg-sage-100 text-sage-700",
  "bg-sky-100 text-sky-800",
  "bg-amber-100 text-amber-800",
  "bg-violet-100 text-violet-800",
  "bg-slate-200 text-slate-700",
  "bg-teal-100 text-teal-800",
];

export function getInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function colourFor(name: string) {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  return palette[Math.abs(hash) % palette.length];
}

type AvatarProps = {
  name: string;
  src?: string;
  size?: keyof typeof sizes;
  /** Optional presence indicator. */
  status?: "online" | "away" | "offline";
  className?: string;
};

export function Avatar({ name, src, size = "md", status, className }: AvatarProps) {
  return (
    <span className={cn("relative inline-flex shrink-0", className)}>
      {src ? (
        <img src={src} alt={name} className={cn("rounded-full object-cover ring-2 ring-white", sizes[size])} />
      ) : (
        <span
          role="img"
          aria-label={name}
          className={cn(
            "inline-flex items-center justify-center rounded-full font-semibold ring-2 ring-white select-none",
            sizes[size],
            colourFor(name),
          )}
        >
          {getInitials(name)}
        </span>
      )}
      {status && (
        <span
          className={cn(
            "absolute right-0 bottom-0 size-2.5 rounded-full ring-2 ring-white",
            status === "online" && "bg-sage-500",
            status === "away" && "bg-amber-400",
            status === "offline" && "bg-slate-300",
          )}
        />
      )}
    </span>
  );
}

type AvatarGroupProps = { names: string[]; max?: number; size?: keyof typeof sizes };

export function AvatarGroup({ names, max = 4, size = "sm" }: AvatarGroupProps) {
  const shown = names.slice(0, max);
  const rest = names.length - shown.length;
  return (
    <div className="flex -space-x-2">
      {shown.map((n) => (
        <Avatar key={n} name={n} size={size} />
      ))}
      {rest > 0 && (
        <span
          className={cn(
            "inline-flex items-center justify-center rounded-full bg-slate-100 font-semibold text-slate-600 ring-2 ring-white",
            sizes[size],
          )}
        >
          +{rest}
        </span>
      )}
    </div>
  );
}
