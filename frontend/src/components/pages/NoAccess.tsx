import { Lock } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";

export function NoAccess() {
  return (
    <Card>
      <EmptyState icon={<Lock />} title="No access" description="Your role doesn't include this area. Ask an Autohub administrator if you need it." />
    </Card>
  );
}
