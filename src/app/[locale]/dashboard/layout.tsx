import { DashboardNav } from "@/components/dashboard/dashboard-nav";

/** Static shell only: every dashboard page checks access itself, inside Suspense. */
export default function DashboardLayout({ children }: LayoutProps<"/[locale]/dashboard">) {
  return (
    <div className="container-page py-10">
      <DashboardNav />
      <div className="mt-8">{children}</div>
    </div>
  );
}
