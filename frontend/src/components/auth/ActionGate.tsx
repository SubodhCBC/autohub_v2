"use client";

import type { ReactNode } from "react";
import { useSession } from "@/store/session";
import { ACTIONS, type ActionId } from "@/domain/workflow";
import { NoAccess } from "@/components/pages/NoAccess";

/**
 * A page that is one workflow step (e.g. /queue/AH-…/invoice) opens only for the
 * roles that may run that step (domain/workflow ACTIONS) — anyone else sees
 * "No access" instead of the form, even by direct URL.
 */
export function ActionGate({ action, children }: { action: ActionId; children: ReactNode }) {
  const session = useSession();
  // Session not known yet: PortalGuard / AuthGate cover the screen.
  if (!session) return children;
  if (!ACTIONS[action].roles.includes(session.role)) return <NoAccess />;
  return children;
}
