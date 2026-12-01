const nzd = new Intl.NumberFormat("en-NZ", { style: "currency", currency: "NZD", maximumFractionDigits: 0 });
const nzdCents = new Intl.NumberFormat("en-NZ", { style: "currency", currency: "NZD", minimumFractionDigits: 2 });
const compact = new Intl.NumberFormat("en-NZ", { notation: "compact", maximumFractionDigits: 1 });

/** $12,480 */
export const money = (n: number) => nzd.format(n);
/** $12,480.50 */
export const moneyExact = (n: number) => nzdCents.format(n);
/** $124.8K */
export const moneyCompact = (n: number) => (Math.abs(n) < 1000 ? nzdCents.format(n) : `$${compact.format(n)}`);
export const num = (n: number) => n.toLocaleString("en-NZ");
/** "1 row", "3 rows" — pass the plural when it isn't just +s. */
export const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;

/** 30 Nov 2026 */
export const date = (iso: string) =>
  new Date(iso).toLocaleDateString("en-NZ", { day: "numeric", month: "short", year: "numeric" });

/** 30 Nov, 2:45 pm */
export const dateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-NZ", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** "3h ago", "2d ago", "in 4d" */
export function relative(iso: string, now = Date.now()) {
  const diff = Date.parse(iso) - now;
  const abs = Math.abs(diff);
  const mins = Math.round(abs / 60_000);
  const hrs = Math.round(abs / 3_600_000);
  const days = Math.round(abs / 86_400_000);
  const label = mins < 60 ? `${Math.max(1, mins)}m` : hrs < 24 ? `${hrs}h` : `${days}d`;
  return diff < 0 ? `${label} ago` : `in ${label}`;
}

export function greeting(d = new Date()) {
  const h = d.getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

/** Short age for a duration in ms: "45m", "6h", "3d". */
export function age(ms: number) {
  const h = ms / 3_600_000;
  if (h < 1) return `${Math.max(1, Math.round(h * 60))}m`;
  if (h < 48) return `${Math.round(h)}h`;
  return `${Math.round(h / 24)}d`;
}
