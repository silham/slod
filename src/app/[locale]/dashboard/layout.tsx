import type { Metadata } from "next";
import { DashboardNav } from "@/components/dashboard/dashboard-nav";

/** Private workspace: never indexed, whatever an individual page sets. */
export const metadata: Metadata = { robots: { index: false, follow: false } };

/** Static shell only: every dashboard page checks access itself, inside Suspense. */
export default function DashboardLayout({ children }: LayoutProps<"/[locale]/dashboard">) {
  return (
    <div className="container-page py-10">
      <DashboardNav />
      <div className="mt-8">{children}</div>
    </div>
  );
}
