import { Badge, type BadgeVariant } from "@/components/ui/Badge";
import { stageMeta } from "@/domain/workflow";
import { ROLE_LABELS, type Role } from "@/types/auth";
import type {
  AdapterMode,
  ApprovalKind,
  ExceptionSeverity,
  ExceptionType,
  OrderStage,
  PaymentStatus,
  StaffUser,
} from "@/types/domain";

const STAGE_VARIANT: Record<OrderStage, BadgeVariant> = {
  captured: "neutral",
  validated: "info",
  charges_review: "violet",
  priced: "info",
  invoice_requested: "warning",
  invoiced: "warning",
  paid: "success",
  release_review: "violet",
  released: "brand",
  delivered: "success",
};

export function StageBadge({ stage }: { stage: OrderStage }) {
  return (
    <Badge variant={STAGE_VARIANT[stage]} dot>
      {stageMeta(stage).label}
    </Badge>
  );
}

const PAYMENT: Record<PaymentStatus, [string, BadgeVariant]> = {
  not_invoiced: ["Not invoiced", "neutral"],
  awaiting: ["Awaiting", "warning"],
  cleared: ["Cleared", "success"],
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
};

const SEVERITY: Record<ExceptionSeverity, BadgeVariant> = { high: "danger", medium: "warning", low: "neutral" };

export function SeverityBadge({ severity }: { severity: ExceptionSeverity }) {
  return <Badge variant={SEVERITY[severity]}>{severity[0].toUpperCase() + severity.slice(1)}</Badge>;
}

const ROLE_VARIANT: Record<Role, BadgeVariant> = { admin: "brand", employee: "info", finance: "warning", checker: "violet" };

export function RoleBadge({ role }: { role: Role }) {
  return <Badge variant={ROLE_VARIANT[role]}>{ROLE_LABELS[role]}</Badge>;
}

export const APPROVAL_LABEL: Record<ApprovalKind, string> = {
  release: "Vehicle release",
  charge_override: "Charge override",
  exception_override: "Funding exception",
  order_change: "Order change",
  stock_check: "Stock check",
};

export function ApprovalKindBadge({ kind }: { kind: ApprovalKind }) {
  return <Badge variant={kind === "release" ? "brand" : "violet"}>{APPROVAL_LABEL[kind]}</Badge>;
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
  mock: ["Mock", "info"],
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
