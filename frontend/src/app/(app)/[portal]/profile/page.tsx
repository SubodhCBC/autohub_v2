import type { Metadata } from "next";
import { ProfilePage } from "@/components/pages/ProfilePage";

export const metadata: Metadata = { title: "Profile settings" };

export default function Page() {
  return <ProfilePage />;
}
