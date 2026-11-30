import type { Metadata } from "next";
import { WorkQueuePage } from "@/components/pages/WorkQueuePage";

export const metadata: Metadata = { title: "My work queue" };

export default function Page() {
  return <WorkQueuePage />;
}
