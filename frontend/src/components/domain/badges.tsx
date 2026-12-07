import { Badge, type BadgeVariant } from "@/components/ui/Badge";
import { statusOf } from "@/domain/workflow";
import { ROLE_LABELS, type Role } from "@/types/auth";
import type {
  AdapterMode,
  ApprovalKind,
  ExceptionSeverity,
  ExceptionType,
  Order,
  PaymentStatus,
  StaffUser,
} from "@/types/domain";

/** The one order status, the same on every portal (see `statusOf`). */
/**
 * One colour per stage (the work-queue group names), so every order at the same stage looks the
 * same whatever its exact status — e.g. all "Awaiting Checker" pills match.
 */
const STAGE_TONE: Record<string, BadgeVariant> = {
  "Price & PO": "neutral",
  "Generate invoice": "info",
  "Awaiting payment": "warning",
  "Payment Completed": "violet",
  "Awaiting Checker": "info",
  "Release clearance": "violet",
  "Ready for release": "success",
  Released: "success",
};

/**
 * The order's status. With `label` (the viewer's queue stage) the pill shows the stage and takes
 * the stage's colour; the exact status stays in the tooltip.
 */
export function StatusBadge({ order, label }: { order: Order; label?: string }) {
  const st = statusOf(order);
  const tone = (label && STAGE_TONE[label]) || (st.tone as BadgeVariant);
  return (
    <Badge variant={tone} dot title={label && label !== st.label ? `${st.label} — ${st.todo}` : st.todo}>
      {label ?? st.label}
    </Badge>
  );
}

const PAYMENT: Record<PaymentStatus, [string, BadgeVariant]> = {
  not_invoiced: ["Not invoiced", "neutral"],
  awaiting: ["Unpaid", "warning"],
  received: ["Received", "info"],
  cleared: ["Paid", "success"],
  held: ["On hold", "danger"],
};

export function PaymentBadge({ status }: { status: PaymentStatus }) {
  const [label, v] = PAYMENT[status];
  return (
    <Badge variant={v} dot>
      {label}
    </Badge>
  );
}

export const EXCEPTION_TYPE_LABEL: Record<ExceptionType, string> = {
  validation: "Validation",
  duplicate: "Duplicate",
  missing_evidence: "Missing evidence",
  pricing: "Pricing",
  payment: "Payment",
  reconciliation: "Reconciliation",
  other: "Other",
};

const SEVERITY: Record<ExceptionSeverity, BadgeVariant> = { high: "danger", medium: "warning", low: "neutral" };

export function SeverityBadge({ severity }: { severity: ExceptionSeverity }) {
  return <Badge variant={SEVERITY[severity]}>{severity[0].toUpperCase() + severity.slice(1)}</Badge>;
}

const ROLE_VARIANT: Record<Role, BadgeVariant> = { admin: "brand", employee: "info", finance: "warning", checker: "violet", customer: "neutral" };

export function RoleBadge({ role }: { role: Role }) {
  return <Badge variant={ROLE_VARIANT[role]}>{ROLE_LABELS[role]}</Badge>;
}

export const APPROVAL_LABEL: Record<ApprovalKind, string> = {
  release: "Release clearance",
  order_change: "Order change",
  stock_check: "Stock check",
  inspection: "Inspection",
};

/** What the Checker is asked to do — the status pill on the Checker's "Needs your action" list. */
const CHECKER_REQUEST: Record<ApprovalKind, [string, BadgeVariant]> = {
  inspection: ["High Risk", "danger"],
  release: ["Release approval", "violet"],
  order_change: ["Order change", "neutral"],
  stock_check: ["Stock check", "neutral"],
};

export function CheckerRequestBadge({ kind }: { kind: ApprovalKind }) {
  const [label, v] = CHECKER_REQUEST[kind];
  return (
    <Badge variant={v} dot>
      {label}
    </Badge>
  );
}

export function ApprovalKindBadge({ kind }: { kind: ApprovalKind }) {
  return <Badge variant={kind === "release" ? "violet" : "neutral"}>{APPROVAL_LABEL[kind]}</Badge>;
}

const USER_STATUS: Record<StaffUser["status"], [string, BadgeVariant]> = {
  active: ["Active", "success"],
  invited: ["Invited", "info"],
  suspended: ["Suspended", "neutral"],
};

export function UserStatusBadge({ status }: { status: StaffUser["status"] }) {
  const [label, v] = USER_STATUS[status];
  return (
    <Badge variant={v} dot>
      {label}
    </Badge>
  );
}

const ADAPTER: Record<AdapterMode, [string, BadgeVariant]> = {
  live: ["Live", "success"],
  mock: ["Sandbox", "info"],
  disabled: ["Disabled", "neutral"],
};

export function AdapterBadge({ mode }: { mode: AdapterMode }) {
  const [label, v] = ADAPTER[mode];
  return (
    <Badge variant={v} dot pulse={mode === "live"}>
      {label}
    </Badge>
  );
}
